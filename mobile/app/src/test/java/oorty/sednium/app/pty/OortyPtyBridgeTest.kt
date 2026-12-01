package oorty.sednium.app.pty

import kotlinx.coroutines.test.runTest
import oorty.sednium.app.workspace.LocalWorkspaceManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class OortyPtyBridgeTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    /**
     * Real `/bin/sh` process-backed [PtyBackend] so persistent `cd` and `export`
     * semantics in [OortyPtyBridge.execInPersistentShell] are verified on host JVM.
     */
    private class HostShPtyBackend : PtyBackend {
        private data class ProcSession(val process: Process, val stdin: OutputStream, val stdout: InputStream)
        private val sessions = ConcurrentHashMap<Int, ProcSession>()
        private val nextId = AtomicInteger(1)

        override val isAvailable: Boolean = true

        override fun open(cwd: String, cols: Int, rows: Int, envVars: Array<String>?): Int {
            val pb = ProcessBuilder("/bin/sh")
                .directory(File(cwd))
                .redirectErrorStream(true)
            envVars?.forEach { entry ->
                val idx = entry.indexOf('=')
                if (idx > 0) pb.environment()[entry.substring(0, idx)] = entry.substring(idx + 1)
            }
            val proc = pb.start()
            val id = nextId.getAndIncrement()
            sessions[id] = ProcSession(proc, proc.outputStream, proc.inputStream)
            return id
        }

        override fun read(handle: Int, timeoutMs: Int): ByteArray? {
            val session = sessions[handle] ?: return null
            val avail = session.stdout.available()
            if (avail > 0) {
                val buf = ByteArray(avail.coerceAtMost(8192))
                val n = session.stdout.read(buf)
                return if (n > 0) buf.copyOf(n) else null
            }
            if (!session.process.isAlive) {
                return null
            }
            Thread.sleep(10)
            return ByteArray(0)
        }

        override fun write(handle: Int, data: ByteArray): Int {
            val session = sessions[handle] ?: return -1
            session.stdin.write(data)
            session.stdin.flush()
            return data.size
        }

        override fun resize(handle: Int, cols: Int, rows: Int): Boolean = sessions.containsKey(handle)

        override fun signal(handle: Int, sig: Int): Boolean = sessions.containsKey(handle)

        override fun close(handle: Int): Int {
            val s = sessions.remove(handle) ?: return -1
            s.process.destroyForcibly()
            return 0
        }
    }

    @Test
    fun persistentShellPreservesCdAndExportedEnvVarsAcrossCommands() = runTest {
        val workspace = tempFolder.newFolder("workspace")
        val sub = File(workspace, "sub_project").apply { mkdirs() }
        val termuxFakeBin = tempFolder.newFolder("termux_bin")
        val bridge = OortyPtyBridge(
            workspaceManager = LocalWorkspaceManager(workspace),
            backend = HostShPtyBackend(),
            termuxBinDir = termuxFakeBin
        )

        val env = bridge.buildEnvironment(workspace)
        val pathEntry = env.first { it.startsWith("PATH=") }
        assertTrue(pathEntry.startsWith("PATH=${termuxFakeBin.absolutePath}:"))

        val cdRes = bridge.execInPersistentShell("agent-default", "cd sub_project && export OORTY_VAR=phase3b")
        assertEquals(0, cdRes.exitCode)

        val checkRes = bridge.execInPersistentShell("agent-default", "pwd && echo \$OORTY_VAR")
        assertEquals(0, checkRes.exitCode)
        assertTrue(checkRes.output.contains(sub.canonicalPath))
        assertTrue(checkRes.output.contains("phase3b"))

        val failRes = bridge.execInPersistentShell("agent-default", "false")
        assertEquals(1, failRes.exitCode)

        bridge.closeSession("agent-default")
    }
}
