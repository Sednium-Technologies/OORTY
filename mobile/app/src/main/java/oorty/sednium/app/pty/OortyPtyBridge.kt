package oorty.sednium.app.pty

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import oorty.sednium.app.api.OortyNativeEngine
import oorty.sednium.app.workspace.LocalWorkspaceManager
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

data class PtyExecResult(
    val exitCode: Int,
    val output: String,
    val timedOut: Boolean = false
)

data class PtySessionState(
    val sessionId: String,
    val cwd: String,
    val isAlive: Boolean,
    val cols: Int,
    val rows: Int
)

/**
 * Backend abstraction over the native JNI POSIX PTY so unit tests can
 * substitute an in-memory/process PTY fake on host JVMs.
 */
interface PtyBackend {
    val isAvailable: Boolean
    fun open(cwd: String, cols: Int, rows: Int, envVars: Array<String>?): Int
    fun read(handle: Int, timeoutMs: Int): ByteArray?
    fun write(handle: Int, data: ByteArray): Int
    fun resize(handle: Int, cols: Int, rows: Int): Boolean
    fun signal(handle: Int, sig: Int): Boolean
    fun close(handle: Int): Int
}

object JniPtyBackend : PtyBackend {
    override val isAvailable: Boolean
        get() = OortyNativeEngine.isNativeLoaded

    override fun open(cwd: String, cols: Int, rows: Int, envVars: Array<String>?): Int =
        OortyNativeEngine.openPty(cwd, cols, rows, envVars)

    override fun read(handle: Int, timeoutMs: Int): ByteArray? =
        OortyNativeEngine.readPty(handle, timeoutMs)

    override fun write(handle: Int, data: ByteArray): Int =
        OortyNativeEngine.writePty(handle, data)

    override fun resize(handle: Int, cols: Int, rows: Int): Boolean =
        OortyNativeEngine.resizePty(handle, cols, rows)

    override fun signal(handle: Int, sig: Int): Boolean =
        OortyNativeEngine.signalPty(handle, sig)

    override fun close(handle: Int): Int =
        OortyNativeEngine.closePty(handle)
}

/**
 * Manages real persistent POSIX PTY shell sessions backed by `oorty_pty.cpp` (JNI).
 *
 * Preserves working directory (`cd`), exported environment variables, interactive
 * ANSI streams, Ctrl+C signal delivery (`kill(-pgid, SIGINT)`), and serializes
 * programmatic `execInPersistentShell` commands with a per-session [Mutex] and
 * split-literal sentinel exit markers.
 */
class OortyPtyBridge internal constructor(
    private val workspaceManager: LocalWorkspaceManager,
    private val backend: PtyBackend = JniPtyBackend,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val termuxBinDir: File = File(TERMUX_BIN_PATH)
) {

    constructor(context: Context) : this(
        workspaceManager = LocalWorkspaceManager(context.applicationContext)
    )

    private class ManagedSession(
        val sessionId: String,
        val handle: Int,
        val initialCwd: String,
        var cols: Int,
        var rows: Int,
        val execMutex: Mutex = Mutex(),
        val outputFlow: MutableSharedFlow<ByteArray> = MutableSharedFlow(
            replay = 0,
            extraBufferCapacity = 256,
            onBufferOverflow = BufferOverflow.DROP_OLDEST
        ),
        val stateFlow: MutableStateFlow<PtySessionState> = MutableStateFlow(
            PtySessionState(sessionId, initialCwd, isAlive = true, cols = cols, rows = rows)
        ),
        var readerJob: Job? = null
    )

    private val sessions = ConcurrentHashMap<String, ManagedSession>()
    private val sessionCreateLock = Any()

    fun createSession(
        sessionId: String = UUID.randomUUID().toString(),
        cwd: File? = null,
        cols: Int = 80,
        rows: Int = 24
    ): PtySessionState {
        synchronized(sessionCreateLock) {
            sessions[sessionId]?.let { existing ->
                if (existing.stateFlow.value.isAlive) {
                    return existing.stateFlow.value
                }
                closeSession(sessionId)
            }

            val resolvedDir = if (cwd != null) {
                runCatching { workspaceManager.resolveSafe(cwd.absolutePath) }
                    .getOrElse { workspaceManager.rootDir }
            } else {
                workspaceManager.rootDir
            }
            if (!resolvedDir.exists()) {
                resolvedDir.mkdirs()
            }

            val envVars = buildEnvironment(resolvedDir)
            val handle = backend.open(resolvedDir.absolutePath, cols, rows, envVars)
            if (handle <= 0) {
                throw IllegalStateException("Failed to open POSIX PTY session (nativeAvailable=${backend.isAvailable})")
            }

            val managed = ManagedSession(
                sessionId = sessionId,
                handle = handle,
                initialCwd = resolvedDir.absolutePath,
                cols = cols,
                rows = rows
            )
            sessions[sessionId] = managed

            managed.readerJob = scope.launch {
                try {
                    while (isActive) {
                        val chunk = backend.read(handle, 50)
                        if (chunk == null) {
                            break
                        }
                        if (chunk.isNotEmpty()) {
                            managed.outputFlow.tryEmit(chunk)
                        }
                    }
                } catch (_: CancellationException) {
                    // Normal shutdown
                } finally {
                    managed.stateFlow.value = managed.stateFlow.value.copy(isAlive = false)
                }
            }

            return managed.stateFlow.value
        }
    }

    fun getOrCreateSession(sessionId: String, cwd: File? = null): PtySessionState {
        val existing = sessions[sessionId]
        if (existing != null && existing.stateFlow.value.isAlive) {
            return existing.stateFlow.value
        }
        return createSession(sessionId = sessionId, cwd = cwd)
    }

    fun outputFlow(sessionId: String): Flow<ByteArray> =
        sessions[sessionId]?.outputFlow?.asSharedFlow()
            ?: MutableSharedFlow<ByteArray>().asSharedFlow()

    fun sessionStateFlow(sessionId: String): StateFlow<PtySessionState?> =
        sessions[sessionId]?.stateFlow?.asStateFlow()
            ?: MutableStateFlow(null)

    fun write(sessionId: String, data: ByteArray): Boolean {
        val session = sessions[sessionId] ?: return false
        if (!session.stateFlow.value.isAlive) return false
        return backend.write(session.handle, data) >= 0
    }

    fun write(sessionId: String, text: String): Boolean =
        write(sessionId, text.toByteArray(Charsets.UTF_8))

    fun resize(sessionId: String, cols: Int, rows: Int): Boolean {
        val session = sessions[sessionId] ?: return false
        val ok = backend.resize(session.handle, cols, rows)
        if (ok) {
            session.cols = cols
            session.rows = rows
            session.stateFlow.value = session.stateFlow.value.copy(cols = cols, rows = rows)
        }
        return ok
    }

    fun sendInterrupt(sessionId: String): Boolean {
        val session = sessions[sessionId] ?: return false
        val signaled = backend.signal(session.handle, SIGINT)
        if (!signaled) {
            return backend.write(session.handle, byteArrayOf(0x03)) >= 0
        }
        return true
    }

    fun closeSession(sessionId: String) {
        val session = sessions.remove(sessionId) ?: return
        session.stateFlow.value = session.stateFlow.value.copy(isAlive = false)
        session.readerJob?.cancel()
        backend.close(session.handle)
    }

    /**
     * Executes [cmd] inside a persistent shell session identified by [sessionId],
     * preserving working directory (`cd`) and exported environment variables across calls.
     *
     * Uses a per-session [Mutex] and split-literal begin/end sentinel markers so echoed
     * input lines never trigger false sentinel matches.
     */
    suspend fun execInPersistentShell(
        sessionId: String = DEFAULT_AGENT_SESSION_ID,
        cmd: String,
        timeoutMs: Long = 30_000L,
        workingDir: File? = null
    ): PtyExecResult {
        getOrCreateSession(sessionId, workingDir)
        val session = sessions[sessionId]
            ?: return PtyExecResult(-1, "PTY session '$sessionId' could not be initialized")

        return session.execMutex.withLock {
            if (!session.stateFlow.value.isAlive) {
                getOrCreateSession(sessionId, workingDir)
            }
            val active = sessions[sessionId]
                ?: return@withLock PtyExecResult(-1, "PTY session '$sessionId' is closed")

            val token = UUID.randomUUID().toString().replace("-", "")
            val beginMarker = "__OORTY_BEGIN_${token}__"
            val endPrefix = "__OORTY_END_${token}__:"
            val beginSplit = "'__OORTY_B''EGIN_${token}__'"
            val endSplit = "'__OORTY_E''ND_${token}__'"

            val buffer = StringBuilder()
            val collectorReady = CompletableCollectorState()
            val collectJob = scope.launch {
                active.outputFlow.collect { bytes ->
                    val chunk = bytes.toString(Charsets.UTF_8)
                    synchronized(collectorReady) {
                        buffer.append(chunk)
                    }
                }
            }

            // Brief yield so collector subscription is active before writing command
            delay(15)

            val optionalCd = if (workingDir != null) {
                val safeDir = runCatching { workspaceManager.resolveSafe(workingDir.absolutePath) }
                    .getOrElse { workspaceManager.rootDir }
                "cd ${shellQuote(safeDir.absolutePath)}\n"
            } else {
                ""
            }

            // Split literals in printf arguments ensure PTY echo never matches begin/end markers.
            val payload = buildString {
                append("printf '%s\\n' ").append(beginSplit).append('\n')
                if (optionalCd.isNotEmpty()) append(optionalCd)
                append(cmd.trimEnd('\r', '\n')).append('\n')
                append("__oorty_ec=\$?\n")
                append("printf '\\n%s:%d\\n' ").append(endSplit).append(" \"\$__oorty_ec\"\n")
            }

            val written = backend.write(active.handle, payload.toByteArray(Charsets.UTF_8))
            if (written < 0) {
                collectJob.cancel()
                return@withLock PtyExecResult(-1, "Failed to write command to PTY session '$sessionId'")
            }

            val endRegex = Regex("""${Regex.escape(endPrefix)}(-?\d+)\r?\n""")
            var matchedExitCode: Int? = null
            var capturedBody = ""

            val completed = withTimeoutOrNull(timeoutMs) {
                while (isActive) {
                    val snapshot = synchronized(collectorReady) {
                        buffer.toString().replace("\r\n", "\n").replace('\r', '\n')
                    }
                    val beginIdx = snapshot.indexOf(beginMarker)
                    if (beginIdx >= 0) {
                        val afterBegin = snapshot.substring(beginIdx + beginMarker.length).trimStart('\n')
                        val endMatch = endRegex.find(afterBegin)
                        if (endMatch != null) {
                            matchedExitCode = endMatch.groupValues[1].toIntOrNull() ?: 0
                            capturedBody = afterBegin.substring(0, endMatch.range.first).trimEnd('\n')
                            break
                        }
                    }
                    delay(20)
                }
                true
            } ?: false

            collectJob.cancel()

            if (!completed || matchedExitCode == null) {
                sendInterrupt(sessionId)
                val partial = synchronized(collectorReady) {
                    val norm = buffer.toString().replace("\r\n", "\n").replace('\r', '\n')
                    val idx = norm.indexOf(beginMarker)
                    if (idx >= 0) norm.substring(idx + beginMarker.length).trim() else norm.trim()
                }
                val timeoutMsg = buildString {
                    if (partial.isNotEmpty()) appendLine(partial)
                    append("Command timed out after ${timeoutMs}ms")
                }
                return@withLock PtyExecResult(-1, timeoutMsg, timedOut = true)
            }

            PtyExecResult(
                exitCode = matchedExitCode ?: 0,
                output = capturedBody,
                timedOut = false
            )
        }
    }

    fun execInPersistentShellBlocking(
        sessionId: String = DEFAULT_AGENT_SESSION_ID,
        cmd: String,
        timeoutMs: Long = 30_000L,
        workingDir: File? = null
    ): PtyExecResult = runBlocking {
        execInPersistentShell(sessionId = sessionId, cmd = cmd, timeoutMs = timeoutMs, workingDir = workingDir)
    }

    internal fun buildEnvironment(homeDir: File): Array<String> {
        val basePath = System.getenv("PATH") ?: "/system/bin:/system/xbin:/vendor/bin"
        val effectivePath = if (termuxBinDir.exists() && termuxBinDir.isDirectory && termuxBinDir.canRead()) {
            "${termuxBinDir.absolutePath}:$basePath"
        } else {
            basePath
        }
        return arrayOf(
            "TERM=xterm-256color",
            "HOME=${homeDir.absolutePath}",
            "PWD=${homeDir.absolutePath}",
            "PATH=$effectivePath"
        )
    }

    private fun shellQuote(value: String): String =
        "'" + value.replace("'", "'\"'\"'") + "'"

    private class CompletableCollectorState

    companion object {
        const val DEFAULT_AGENT_SESSION_ID = "agent-default"
        const val INTERACTIVE_TERMINAL_SESSION_ID = "ui-terminal"
        const val TERMUX_BIN_PATH = "/data/data/com.termux/files/usr/bin"
        private const val SIGINT = 2

        @Volatile
        private var instance: OortyPtyBridge? = null

        fun getInstance(context: Context): OortyPtyBridge =
            instance ?: synchronized(this) {
                instance ?: OortyPtyBridge(context.applicationContext).also { instance = it }
            }
    }
}
