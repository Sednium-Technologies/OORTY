package oorty.sednium.app.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import oorty.sednium.app.MainActivity
import oorty.sednium.app.R
import oorty.sednium.app.model.ModelProvider

/**
 * Android Foreground Service providing Low Memory Killer (LMK) immunity for Oorty.
 * Drops process oom_score_adj to foreground tier (0-50), preventing Android from
 * terminating the process while loading or generating with local or API models.
 * Displays an ongoing system notification with an explicit "Stop" action button.
 */
class ModelRunnerService : Service() {

    companion object {
        private const val TAG = "ModelRunnerService"
        const val CHANNEL_ID = "oorty_neural_engine"
        const val NOTIFICATION_ID = 4040

        const val ACTION_START_MODEL = "oorty.sednium.app.service.START_MODEL"
        const val ACTION_UPDATE_STATUS = "oorty.sednium.app.service.UPDATE_STATUS"
        const val ACTION_STOP_MODEL = "oorty.sednium.app.service.STOP_MODEL"

        const val EXTRA_MODEL_NAME = "extra_model_name"
        const val EXTRA_PROVIDER = "extra_provider"
        const val EXTRA_STATUS = "extra_status"

        /**
         * Global listener invoked when user taps the "Stop" button in the notification.
         */
        @Volatile
        var onStopRequested: (() -> Unit)? = null

        fun start(context: Context, modelName: String, provider: ModelProvider, customStatus: String? = null) {
            try {
                val intent = Intent(context, ModelRunnerService::class.java).apply {
                    action = ACTION_START_MODEL
                    putExtra(EXTRA_MODEL_NAME, modelName)
                    putExtra(EXTRA_PROVIDER, provider.name)
                    if (customStatus != null) {
                        putExtra(EXTRA_STATUS, customStatus)
                    }
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to start ModelRunnerService: ${e.message}")
            }
        }

        fun updateStatus(context: Context, status: String) {
            try {
                val intent = Intent(context, ModelRunnerService::class.java).apply {
                    action = ACTION_UPDATE_STATUS
                    putExtra(EXTRA_STATUS, status)
                }
                context.startService(intent)
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to update status on ModelRunnerService: ${e.message}")
            }
        }

        fun stop(context: Context) {
            try {
                val intent = Intent(context, ModelRunnerService::class.java)
                context.stopService(intent)
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to stop ModelRunnerService: ${e.message}")
            }
        }

        fun requestStop() {
            onStopRequested?.invoke()
        }
    }


    private var activeModelName: String = "Oorty Engine"
    private var activeProviderName: String = "Local"
    private var currentStatus: String = "Generating tokens on-device..."

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_MODEL -> {
                Log.i(TAG, "Stop requested from notification action button")
                onStopRequested?.invoke()
                stopForegroundService()
                return START_NOT_STICKY
            }
            ACTION_UPDATE_STATUS -> {
                val newStatus = intent.getStringExtra(EXTRA_STATUS)
                if (!newStatus.isNullOrBlank()) {
                    currentStatus = newStatus
                    updateNotification(buildNotification(currentStatus))
                }
                return START_STICKY
            }
            ACTION_START_MODEL -> {
                val modelName = intent.getStringExtra(EXTRA_MODEL_NAME) ?: "Oorty Model"
                val providerStr = intent.getStringExtra(EXTRA_PROVIDER) ?: ModelProvider.LOCAL_GGUF.name
                val customStatus = intent.getStringExtra(EXTRA_STATUS)

                activeModelName = modelName
                activeProviderName = providerStr

                currentStatus = customStatus ?: deriveStatusText(modelName, providerStr)

                val notification = buildNotification(currentStatus)
                startForegroundCompat(notification)
                return START_STICKY
            }
            else -> {
                // If restarted or launched without specific action, maintain notification
                startForegroundCompat(buildNotification(currentStatus))
                return START_NOT_STICKY
            }
        }
    }

    private fun deriveStatusText(modelName: String, providerStr: String): String {
        return when (providerStr) {
            ModelProvider.LOCAL_GGUF.name -> "Generating tokens on-device ($modelName)..."
            ModelProvider.LOCAL_LITERT.name -> "Generating tokens via Google LiteRT ($modelName)..."
            ModelProvider.LOCAL_EXECUTORCH.name -> "Executing via ExecuTorch PTE ($modelName)..."
            ModelProvider.LOCAL_ONNX.name -> "Executing via ONNX Mobile ($modelName)..."
            ModelProvider.LOCAL_MNN.name -> "Executing via Alibaba MNN ($modelName)..."
            ModelProvider.GOOGLE.name -> "Streaming response from Gemini ($modelName)..."
            ModelProvider.ANTHROPIC.name -> "Streaming response from Claude ($modelName)..."
            ModelProvider.OPENAI.name -> "Streaming response from OpenAI ($modelName)..."
            ModelProvider.GROQ.name -> "Streaming response from Groq ($modelName)..."
            ModelProvider.OPENROUTER.name -> "Streaming response from OpenRouter ($modelName)..."
            else -> "Streaming response from $modelName..."
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                // Android 14+ requires foreground service type
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (t: Throwable) {
            try {
                // Fallback to DATA_SYNC if special use rejected
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            } catch (e: Throwable) {
                Log.w(TAG, "startForeground fallback failed: ${e.message}")
            }
        }
    }

    private fun buildNotification(statusText: String): Notification {
        val appIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            appIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        )

        // PendingIntent for explicit "Stop" action button
        val stopIntent = Intent(this, ModelRunnerService::class.java).apply {
            action = ACTION_STOP_MODEL
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        )

        val title = if (activeProviderName.startsWith("LOCAL")) {
            "Oorty Neural Engine Active"
        } else {
            "Oorty AI Streaming"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(statusText)
            .setSubText(activeModelName)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentIntent(contentPendingIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                stopPendingIntent
            )
            .build()
    }

    private fun updateNotification(notification: Notification) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.notify(NOTIFICATION_ID, notification)
    }

    private fun stopForegroundService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Oorty Neural Engine",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows active AI inference progress and provides quick stop action"
                setShowBadge(false)
            }
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        stopForegroundService()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
