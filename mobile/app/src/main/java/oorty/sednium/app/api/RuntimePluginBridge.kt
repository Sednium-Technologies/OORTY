package oorty.sednium.app.api

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.isActive
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.update.AndroidRuntimeManager
import oorty.sednium.app.update.RuntimeAvailabilitySource
import oorty.sednium.app.update.RuntimePluginMissingException
import oorty.sednium.app.update.RuntimeStatus
import java.io.File

/**
 * Shared IPC & Termux bridge for external W^X-compliant runtime engines (MNN, ExecuTorch).
 * Never executes downloaded binaries from writable app storage.
 */
internal object RuntimePluginBridge {
    const val MSG_START_GENERATION = 1
    const val MSG_STOP_GENERATION = 2
    const val MSG_TOKEN = 10
    const val MSG_DONE = 11
    const val MSG_ERROR = 12
    const val DEFAULT_TERMUX_RESULT_TIMEOUT_MS = 10_000L
    const val DEFAULT_TERMUX_POLL_INTERVAL_MS = 100L

    fun streamViaVerifiedRuntime(
        context: Context,
        engine: RuntimeEngineKind,
        status: RuntimeStatus,
        modelUri: Uri,
        prompt: String,
        systemInstruction: String,
        temperature: Float,
        maxTokens: Int,
        cpuThreads: Int,
        termuxResultTimeoutMs: Long = DEFAULT_TERMUX_RESULT_TIMEOUT_MS,
        termuxPollIntervalMs: Long = DEFAULT_TERMUX_POLL_INTERVAL_MS,
        termuxResultFileProvider: (Context, RuntimeEngineKind) -> File = { ctx, kind ->
            File(ctx.cacheDir, "termux_${kind.name.lowercase()}_${System.currentTimeMillis()}.out")
        }
    ): Flow<String> = callbackFlow {
        when (status.source) {
            RuntimeAvailabilitySource.SIGNED_PLUGIN_APK -> {
                val pkgName = status.packageName
                    ?: throw RuntimePluginMissingException(engine, AndroidRuntimeManager.buildMissingHint(engine))

                val bindIntent = Intent(AndroidRuntimeManager.ACTION_RUNTIME_ENGINE).apply {
                    setPackage(pkgName)
                }

                var serviceMessenger: Messenger? = null
                var bound = false

                val replyHandler = object : Handler(Looper.getMainLooper()) {
                    override fun handleMessage(msg: Message) {
                        when (msg.what) {
                            MSG_TOKEN -> {
                                val token = msg.data.getString("token")
                                if (!token.isNullOrEmpty()) {
                                    trySend(token)
                                }
                            }
                            MSG_DONE -> close()
                            MSG_ERROR -> {
                                val err = msg.data.getString("error") ?: "${engine.name} plugin execution failed"
                                close(IllegalStateException(err))
                            }
                        }
                    }
                }
                val replyMessenger = Messenger(replyHandler)

                val conn = object : ServiceConnection {
                    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
                        if (service == null) {
                            close(RuntimePluginMissingException(engine, AndroidRuntimeManager.buildMissingHint(engine)))
                            return
                        }
                        val messenger = Messenger(service)
                        serviceMessenger = messenger
                        val request = Message.obtain(null, MSG_START_GENERATION).apply {
                            replyTo = replyMessenger
                            data = Bundle().apply {
                                putString("engine", engine.name)
                                putString("model_uri", modelUri.toString())
                                putString("prompt", prompt)
                                putString("system_instruction", systemInstruction)
                                putFloat("temperature", temperature)
                                putInt("max_tokens", maxTokens)
                                putInt("cpu_threads", cpuThreads)
                            }
                        }
                        runCatching { messenger.send(request) }
                            .onFailure { close(it) }
                    }

                    override fun onServiceDisconnected(name: ComponentName?) {
                        serviceMessenger = null
                    }
                }

                bound = runCatching {
                    context.bindService(bindIntent, conn, Context.BIND_AUTO_CREATE)
                }.getOrDefault(false)

                if (!bound) {
                    close(
                        RuntimePluginMissingException(
                            engine = engine,
                            hint = "Failed to bind runtime service in $pkgName. Reinstall the signed Runtime Plugin APK."
                        )
                    )
                }

                awaitClose {
                    runCatching {
                        serviceMessenger?.send(Message.obtain(null, MSG_STOP_GENERATION))
                    }
                    if (bound) {
                        runCatching { context.unbindService(conn) }
                    }
                }
            }

            RuntimeAvailabilitySource.TERMUX_BRIDGE -> {
                val modelPath = modelUri.path?.takeIf { modelUri.scheme == null || modelUri.scheme == "file" }
                    ?: throw RuntimePluginMissingException(
                        engine = engine,
                        hint = "Termux bridge requires a file:// model path accessible to Termux; content:// URIs cannot be passed across Termux IPC."
                    )
                if (!File(modelPath).exists()) {
                    throw IllegalArgumentException("Model file not found at $modelPath")
                }

                val runnerBin = when (engine) {
                    RuntimeEngineKind.MNN -> "mnn-llm-cli"
                    RuntimeEngineKind.EXECUTORCH -> "executorch_llama_runner"
                    else -> engine.name.lowercase()
                }
                val resultFile = termuxResultFileProvider(context, engine)
                resultFile.parentFile?.mkdirs()
                val intent = Intent(AndroidRuntimeManager.TERMUX_RUN_COMMAND_ACTION).apply {
                    setClassName(AndroidRuntimeManager.TERMUX_PACKAGE, "com.termux.app.RunCommandService")
                    putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/$runnerBin")
                    putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("--model", modelPath, "--prompt", prompt))
                    putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
                    resultFile.parentFile?.absolutePath?.let { dirPath ->
                        putExtra("com.termux.RUN_COMMAND_RESULT_DIRECTORY", dirPath)
                        putExtra("com.termux.RUN_COMMAND_RESULT_SINGLE_FILE", true)
                        putExtra("com.termux.RUN_COMMAND_RESULT_FILE_BASENAME", resultFile.name)
                    }
                }
                val started = runCatching { context.startService(intent) }.getOrNull()
                if (started == null) {
                    resultFile.delete()
                    close(
                        RuntimePluginMissingException(
                            engine = engine,
                            hint = "Termux RunCommandService did not accept execution for '$runnerBin'. Ensure Termux external-apps=true and $runnerBin is installed, or install the signed Runtime Plugin APK."
                        )
                    )
                    awaitClose {}
                    return@callbackFlow
                }

                val pollInterval = termuxPollIntervalMs.coerceAtLeast(10L)
                val timeoutMs = termuxResultTimeoutMs.coerceAtLeast(pollInterval)
                val deadlineMs = System.currentTimeMillis() + timeoutMs
                var emittedResult = false
                try {
                    while (isActive && System.currentTimeMillis() <= deadlineMs) {
                        if (resultFile.exists() && resultFile.length() > 0L) {
                            val output = runCatching { resultFile.readText(Charsets.UTF_8) }.getOrNull()
                            if (!output.isNullOrBlank()) {
                                trySend(output)
                                emittedResult = true
                                break
                            }
                        }
                        if (System.currentTimeMillis() >= deadlineMs) break
                        delay(pollInterval)
                    }
                } finally {
                    resultFile.delete()
                }

                if (emittedResult) {
                    close()
                } else {
                    close(
                        RuntimePluginMissingException(
                            engine = engine,
                            hint = "Termux bridge dispatched '$runnerBin', but no result appeared in '${resultFile.name}' within ${timeoutMs}ms (verify Termux external-apps=true and $runnerBin configuration, or install the signed Runtime Plugin APK ${AndroidRuntimeManager.PLUGIN_PACKAGE_BY_ENGINE[engine]})."
                        )
                    )
                }
                awaitClose {
                    resultFile.delete()
                }
            }

            else -> {
                close(
                    RuntimePluginMissingException(
                        engine = engine,
                        hint = status.lastError ?: AndroidRuntimeManager.buildMissingHint(engine)
                    )
                )
                awaitClose {}
            }
        }
    }.flowOn(Dispatchers.IO)
}
