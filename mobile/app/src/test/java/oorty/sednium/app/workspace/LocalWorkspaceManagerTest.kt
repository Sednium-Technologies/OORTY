package oorty.sednium.app.workspace

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.nio.file.Files

class LocalWorkspaceManagerTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun atomicWriteReadSliceListTreeAndDeleteInsideJail() {
        val root = tempFolder.newFolder("workspace")
        val manager = LocalWorkspaceManager(root)

        val written = manager.writeFileAtomic("notes/todo.txt", "line1\nline2\nline3\nline4")
        assertTrue(written.exists())
        assertEquals(root.canonicalFile, manager.rootDir)

        val slice = manager.readFileSlice("notes/todo.txt", startLine = 2, maxLines = 2)
        assertEquals(4, slice.totalLines)
        assertEquals(listOf("line2", "line3"), slice.lines)

        val entries = manager.listTree(recursive = true)
        assertTrue(entries.any { it.relativePath == "notes/todo.txt" && !it.isDirectory })

        assertTrue(manager.deleteSafe("notes/todo.txt"))
        assertFalse(written.exists())
    }

    @Test
    fun rejectsDotDotAndAbsolutePathEscapes() {
        val outer = tempFolder.newFolder("outer")
        val secret = File(outer, "secret.txt").apply { writeText("top-secret") }
        val workspaceDir = File(outer, "workspace").apply { mkdirs() }
        val manager = LocalWorkspaceManager(workspaceDir)

        try {
            manager.resolveSafe("../secret.txt")
            fail("Expected SecurityException for .. traversal")
        } catch (_: SecurityException) {
            // expected
        }

        try {
            manager.resolveSafe("sub/../../secret.txt")
            fail("Expected SecurityException for nested .. traversal")
        } catch (_: SecurityException) {
            // expected
        }

        try {
            manager.resolveSafe(secret.absolutePath)
            fail("Expected SecurityException for absolute path outside jail")
        } catch (_: SecurityException) {
            // expected
        }

        try {
            manager.deleteSafe(".")
            fail("Expected SecurityException when deleting root")
        } catch (_: SecurityException) {
            // expected
        }
    }

    @Test
    fun rejectsSymlinkAndDanglingSymlinkEscapes() {
        val outer = tempFolder.newFolder("sym_outer")
        val outsideTarget = File(outer, "outside.txt").apply { writeText("do-not-read") }
        val workspaceDir = File(outer, "workspace").apply { mkdirs() }
        val manager = LocalWorkspaceManager(workspaceDir)

        val symlink = File(workspaceDir, "escape_link.txt").toPath()
        Files.createSymbolicLink(symlink, outsideTarget.toPath())

        try {
            manager.resolveSafe("escape_link.txt")
            fail("Expected SecurityException for symlink pointing outside jail")
        } catch (_: SecurityException) {
            // expected
        }

        val danglingTarget = File(outer, "nonexistent_outside.txt").toPath()
        val danglingLink = File(workspaceDir, "dangling_link.txt").toPath()
        Files.createSymbolicLink(danglingLink, danglingTarget)

        try {
            manager.resolveSafe("dangling_link.txt")
            fail("Expected SecurityException for dangling symlink pointing outside jail")
        } catch (_: SecurityException) {
            // expected
        }
    }

    @Test
    fun rejectsIntermediateDirectorySymlinkAndDanglingSymlinkEscapes() {
        val outer = tempFolder.newFolder("sym_dir_outer")
        val outsideDir = File(outer, "outside_dir").apply { mkdirs() }
        File(outsideDir, "secret.txt").writeText("secret")
        val workspaceDir = File(outer, "workspace").apply { mkdirs() }
        val manager = LocalWorkspaceManager(workspaceDir)

        // Intermediate directory symlink pointing outside jail
        Files.createSymbolicLink(File(workspaceDir, "escape_dir").toPath(), outsideDir.toPath())

        try {
            manager.resolveSafe("escape_dir/new_file.txt")
            fail("Expected SecurityException for intermediate symlink directory")
        } catch (_: SecurityException) {
            // expected
        }

        try {
            manager.writeFileAtomic("escape_dir/new_file.txt", "pwned")
            fail("Expected SecurityException when writing through intermediate symlink directory")
        } catch (_: SecurityException) {
            // expected
        }
        assertFalse(File(outsideDir, "new_file.txt").exists())

        try {
            manager.resolveSafe("escape_dir/../inside.txt")
            fail("Expected SecurityException for symlink/.. traversal")
        } catch (_: SecurityException) {
            // expected
        }

        // Dangling intermediate directory symlink
        val danglingDirTarget = File(outer, "nonexistent_dir").toPath()
        Files.createSymbolicLink(File(workspaceDir, "dangling_dir").toPath(), danglingDirTarget)
        try {
            manager.resolveSafe("dangling_dir/nested/file.txt")
            fail("Expected SecurityException for dangling intermediate symlink directory")
        } catch (_: SecurityException) {
            // expected
        }

        // Nested intermediate symlink inside a real subdirectory
        val sub = File(workspaceDir, "sub").apply { mkdirs() }
        Files.createSymbolicLink(File(sub, "nested_escape").toPath(), outsideDir.toPath())
        try {
            manager.resolveSafe("sub/nested_escape/secret.txt")
            fail("Expected SecurityException for nested intermediate symlink")
        } catch (_: SecurityException) {
            // expected
        }
    }
}
