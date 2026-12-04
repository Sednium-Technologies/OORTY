package oorty.sednium.app

import java.io.File

internal object TestPathResolver {
    fun resolveRepoFile(relPath: String): File {
        val directCandidates = listOf(
            File(relPath),
            File("app/$relPath"),
            File("mobile/app/$relPath")
        )
        directCandidates.firstOrNull { it.exists() }?.let { return it }

        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val candidates = listOf(
                File(dir, relPath),
                File(dir, "app/$relPath"),
                File(dir, "mobile/app/$relPath")
            )
            candidates.firstOrNull { it.exists() }?.let { return it }
            dir = dir.parentFile
        }
        return File(relPath)
    }

    fun resolveSiblingRepoFile(relPath: String): File? {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relPath)
            if (candidate.exists()) return candidate
            dir = dir.parentFile
        }
        return null
    }
}
