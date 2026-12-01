package oorty.sednium.app.workspace

import android.content.Context
import java.io.File
import java.io.FileNotFoundException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

data class WorkspaceEntry(
    val relativePath: String,
    val name: String,
    val isDirectory: Boolean,
    val sizeBytes: Long,
    val lastModifiedMs: Long,
    val file: File
)

data class WorkspaceFileSlice(
    val relativePath: String,
    val totalLines: Int,
    val startLine: Int,
    val lines: List<String>
)

/**
 * Canonical path-jailed workspace filesystem manager.
 *
 * Every path is resolved against `File(context.filesDir, "workspace").canonicalFile`
 * and verified for strict canonical containment so `..` segments, absolute escapes,
 * and symlink escapes always throw [SecurityException].
 */
class LocalWorkspaceManager(private val workspaceRoot: File) {

    constructor(context: Context) : this(File(context.filesDir, WORKSPACE_DIR_NAME))

    val rootDir: File
        get() {
            if (!workspaceRoot.exists()) {
                workspaceRoot.mkdirs()
            }
            return workspaceRoot.canonicalFile
        }

    fun resolveSafe(relativeOrSubPath: String): File {
        val root = rootDir
        val trimmed = relativeOrSubPath.trim()
        if (trimmed.isEmpty() || trimmed == ".") {
            return root
        }

        val inputFile = File(trimmed)
        if (trimmed.contains('\u0000')) {
            throw SecurityException("Invalid null byte in workspace path")
        }

        val rootPath = root.toPath().normalize()
        val workspaceNormalized = workspaceRoot.toPath().normalize()
        val relativeSegments: List<String> = if (inputFile.isAbsolute) {
            val inputNormalized = inputFile.toPath().normalize()
            val matchedBase = when {
                inputNormalized.startsWith(rootPath) -> rootPath
                inputNormalized.startsWith(workspaceNormalized) -> workspaceNormalized
                else -> throw SecurityException("Path escapes workspace jail: $relativeOrSubPath")
            }
            val rel = matchedBase.relativize(inputNormalized)
            (0 until rel.nameCount).map { rel.getName(it).toString() }
        } else {
            trimmed.replace('\\', '/').split('/')
        }

        var current = rootPath
        for (segment in relativeSegments) {
            if (segment.isEmpty() || segment == ".") {
                continue
            }
            if (segment == "..") {
                if (current == rootPath) {
                    throw SecurityException("Path escapes workspace jail: $relativeOrSubPath")
                }
                current = current.parent ?: rootPath
                continue
            }
            current = current.resolve(segment)
            if (Files.isSymbolicLink(current)) {
                throw SecurityException("Symlink traversal is not allowed in workspace jail: $relativeOrSubPath")
            }
        }

        val canonical = current.toFile().canonicalFile
        if (!isContainedInRoot(canonical, root)) {
            throw SecurityException("Path escapes workspace jail: $relativeOrSubPath")
        }
        return canonical
    }

    fun listTree(
        subPath: String = "",
        recursive: Boolean = true,
        maxDepth: Int = 4
    ): List<WorkspaceEntry> {
        val root = rootDir
        val startDir = resolveSafe(subPath)
        if (!startDir.exists()) {
            return emptyList()
        }
        if (!startDir.isDirectory) {
            return listOf(toEntry(startDir, root))
        }

        val entries = mutableListOf<WorkspaceEntry>()
        collectEntries(startDir, root, depth = 0, maxDepth = if (recursive) maxDepth else 0, out = entries)
        return entries
    }

    fun readFileSlice(
        relativeOrSubPath: String,
        startLine: Int = 1,
        maxLines: Int = 200
    ): WorkspaceFileSlice {
        val root = rootDir
        val file = resolveSafe(relativeOrSubPath)
        if (!file.exists()) {
            throw FileNotFoundException("File not found in workspace: ${relativePathOf(file, root)}")
        }
        if (!file.isFile) {
            throw IllegalArgumentException("Path is a directory, not a file: ${relativePathOf(file, root)}")
        }

        val safeStart = startLine.coerceAtLeast(1)
        val safeMax = maxLines.coerceAtLeast(1)
        val allLines = file.readLines()
        val sliced = allLines.drop(safeStart - 1).take(safeMax)

        return WorkspaceFileSlice(
            relativePath = relativePathOf(file, root),
            totalLines = allLines.size,
            startLine = safeStart,
            lines = sliced
        )
    }

    fun writeFileAtomic(
        relativeOrSubPath: String,
        content: String,
        append: Boolean = false
    ): File {
        val root = rootDir
        val target = resolveSafe(relativeOrSubPath)
        if (target == root) {
            throw IllegalArgumentException("Cannot overwrite workspace root directory as a file")
        }
        if (target.exists() && target.isDirectory) {
            throw IllegalArgumentException("Target path is a directory: ${relativePathOf(target, root)}")
        }

        val parent = target.parentFile ?: root
        if (!isContainedInRoot(parent.canonicalFile, root)) {
            throw SecurityException("Parent directory escapes workspace jail: $relativeOrSubPath")
        }
        if (!parent.exists()) {
            parent.mkdirs()
        }

        if (append) {
            target.appendText(content)
            return target
        }

        val tmpFile = File(parent, ".${target.name}.${System.nanoTime()}.tmp")
        try {
            tmpFile.outputStream().use { out ->
                out.write(content.toByteArray(Charsets.UTF_8))
                out.fd.sync()
            }
            moveAtomically(tmpFile, target)
        } catch (e: Exception) {
            tmpFile.delete()
            throw e
        }
        return target
    }

    fun deleteSafe(relativeOrSubPath: String, recursive: Boolean = false): Boolean {
        val root = rootDir
        val target = resolveSafe(relativeOrSubPath)
        if (target == root) {
            throw SecurityException("Cannot delete workspace root directory")
        }
        if (!target.exists() && !Files.isSymbolicLink(target.toPath())) {
            return false
        }
        return if (recursive && target.isDirectory) {
            target.deleteRecursively()
        } else {
            target.delete()
        }
    }

    fun relativePathOf(file: File, root: File = rootDir): String {
        val canonicalFile = file.canonicalFile
        if (canonicalFile == root) return "."
        val prefix = root.path.trimEnd(File.separatorChar) + File.separatorChar
        return if (canonicalFile.path.startsWith(prefix)) {
            canonicalFile.path.removePrefix(prefix)
        } else {
            canonicalFile.name
        }
    }

    private fun collectEntries(
        dir: File,
        root: File,
        depth: Int,
        maxDepth: Int,
        out: MutableList<WorkspaceEntry>
    ) {
        val children = dir.listFiles() ?: return
        val sorted = children.sortedWith(
            compareBy<File> { if (it.isDirectory) 0 else 1 }
                .thenByDescending { it.lastModified() }
                .thenBy { it.name.lowercase() }
        )
        for (child in sorted) {
            val childCanonical = runCatching { child.canonicalFile }.getOrNull() ?: continue
            if (!isContainedInRoot(childCanonical, root)) continue
            out.add(toEntry(childCanonical, root))
            if (childCanonical.isDirectory && depth < maxDepth) {
                collectEntries(childCanonical, root, depth + 1, maxDepth, out)
            }
        }
    }

    private fun toEntry(file: File, root: File): WorkspaceEntry = WorkspaceEntry(
        relativePath = relativePathOf(file, root),
        name = file.name,
        isDirectory = file.isDirectory,
        sizeBytes = if (file.isFile) file.length() else 0L,
        lastModifiedMs = file.lastModified(),
        file = file
    )

    private fun isContainedInRoot(candidateCanonical: File, rootCanonical: File): Boolean {
        if (candidateCanonical == rootCanonical) return true
        val rootPrefix = rootCanonical.path.trimEnd(File.separatorChar) + File.separatorChar
        return candidateCanonical.path.startsWith(rootPrefix)
    }

    private fun moveAtomically(tmpFile: File, targetFile: File) {
        try {
            Files.move(
                tmpFile.toPath(),
                targetFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE
            )
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(
                tmpFile.toPath(),
                targetFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING
            )
        }
    }

    companion object {
        const val WORKSPACE_DIR_NAME = "workspace"
    }
}
