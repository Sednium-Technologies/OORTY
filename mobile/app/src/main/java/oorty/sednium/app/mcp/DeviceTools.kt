package oorty.sednium.app.mcp

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.AlarmClock
import android.provider.Settings
import android.view.KeyEvent
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import oorty.sednium.app.plugins.device.DeviceAutomator
import oorty.sednium.app.pty.OortyPtyBridge
import oorty.sednium.app.service.OortyAccessibilityService
import oorty.sednium.app.workspace.LocalWorkspaceManager
import java.io.File
import java.net.URLEncoder
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Expanded built-in tool suite for Android Oorty & Oorts multi-agent swarms.
 * Provides:
 * 1. Accessibility & Computer-Use (inspect_screen, tap_coordinates, tap_element, type_text, swipe, scroll, press_global_key)
 * 2. Hardware & System Settings (set_volume, get_volume, set_ringer_mode, media_control, open_connectivity_panel, open_hotspot_settings)
 * 3. Communications & Direct Intents (send_whatsapp_message, send_sms, dial_phone, set_alarm, set_timer)
 * 4. Filesystem tools (read_file, write_file, list_directory, file_search, delete_file)
 * 5. Shell execution (run_command via ProcessBuilder with exit codes and stdout/stderr)
 * 6. System & Device Telemetry (get_device_telemetry, battery, RAM, storage, network)
 * 7. Clipboard & System Bridges (clipboard_read, clipboard_write, send_notification, open_url, launch_app, toggle_flashlight)
 */
object DeviceTools {

    // -------------------------------------------------------------------------
    // VISION & COMPUTER-USE TOOLS (ACCESSIBILITY SERVICE)
    // -------------------------------------------------------------------------

    val INSPECT_SCREEN_TOOL = Tool(
        name = "inspect_screen",
        description = "Inspect the active screen view and return interactive UI elements, clickable buttons, input fields, and screen bounds.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {}
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val TAP_COORDINATES_TOOL = Tool(
        name = "tap_coordinates",
        description = "Simulate an on-screen tap / click gesture at exact (x, y) pixel coordinates.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("x") {
                    put("type", JsonPrimitive("number"))
                    put("description", JsonPrimitive("X coordinate in pixels"))
                }
                putJsonObject("y") {
                    put("type", JsonPrimitive("number"))
                    put("description", JsonPrimitive("Y coordinate in pixels"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("x"))
                add(JsonPrimitive("y"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val TAP_ELEMENT_TOOL = Tool(
        name = "tap_element",
        description = "Find and click an interactive UI element by visible text label, accessibility content description, or resource ID.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("target") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Visible text, button label, or resource ID to click"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("target"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val TYPE_TEXT_TOOL = Tool(
        name = "type_text",
        description = "Enter or type text into the currently active or focused input field.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("text") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Text string to type into the focused input"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("text"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SWIPE_TOOL = Tool(
        name = "swipe",
        description = "Dispatch a swipe gesture on screen from starting coordinates to ending coordinates.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("start_x") { put("type", JsonPrimitive("number")) }
                putJsonObject("start_y") { put("type", JsonPrimitive("number")) }
                putJsonObject("end_x") { put("type", JsonPrimitive("number")) }
                putJsonObject("end_y") { put("type", JsonPrimitive("number")) }
                putJsonObject("duration_ms") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Duration of the swipe gesture in milliseconds (default 300)"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("start_x"))
                add(JsonPrimitive("start_y"))
                add(JsonPrimitive("end_x"))
                add(JsonPrimitive("end_y"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SCROLL_TOOL = Tool(
        name = "scroll",
        description = "Scroll the current screen or view in a specified direction (up, down, left, right).",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("direction") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Scroll direction: 'up', 'down', 'left', or 'right'"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("direction"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val PRESS_GLOBAL_KEY_TOOL = Tool(
        name = "press_global_key",
        description = "Dispatch system navigation actions (back, home, recents, notifications, quick_settings, screenshot).",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("key") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Action: 'back', 'home', 'recents', 'notifications', 'quick_settings', 'screenshot'"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("key"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // HARDWARE & SYSTEM SETTINGS TOOLS
    // -------------------------------------------------------------------------

    val SET_VOLUME_TOOL = Tool(
        name = "set_volume",
        description = "Adjust device volume level (0-100%) for media, ring, alarm, notification, or system audio.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("volume_percent") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Volume percentage between 0 and 100"))
                }
                putJsonObject("stream") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Audio stream: 'media', 'ring', 'alarm', 'notification', 'system' (default 'media')"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("volume_percent"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val GET_VOLUME_TOOL = Tool(
        name = "get_volume",
        description = "Retrieve current and maximum volume levels across audio streams (media, ring, alarm, notification).",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("stream") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Optional specific stream: 'media', 'ring', 'alarm', 'notification'"))
                }
            }
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val SET_RINGER_MODE_TOOL = Tool(
        name = "set_ringer_mode",
        description = "Switch device ringer mode between 'normal', 'vibrate', and 'silent'.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("mode") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Mode: 'normal', 'vibrate', or 'silent'"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("mode"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val MEDIA_CONTROL_TOOL = Tool(
        name = "media_control",
        description = "Control media playback (play, pause, play_pause, next, previous, stop) for active media players.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("action") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Media action: 'play', 'pause', 'play_pause', 'next', 'previous', 'stop'"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("action"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val OPEN_CONNECTIVITY_PANEL_TOOL = Tool(
        name = "open_connectivity_panel",
        description = "Open the system connectivity popup panel or settings for Wi-Fi, Internet, Volume, or NFC.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("panel") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Panel type: 'internet', 'wifi', 'volume', 'nfc' (default 'internet')"))
                }
            }
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val OPEN_HOTSPOT_SETTINGS_TOOL = Tool(
        name = "open_hotspot_settings",
        description = "Directly open Android Tethering and Portable Hotspot settings for immediate toggle.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {}
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // COMMUNICATIONS & INTENTS
    // -------------------------------------------------------------------------

    val SEND_WHATSAPP_MESSAGE_TOOL = Tool(
        name = "send_whatsapp_message",
        description = "Send a WhatsApp chat message pre-filled to a specified phone number.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("phone") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Recipient phone number with country code (e.g. +1234567890)"))
                }
                putJsonObject("message") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Message text to send"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("phone"))
                add(JsonPrimitive("message"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SEND_SMS_TOOL = Tool(
        name = "send_sms",
        description = "Open SMS messenger with a phone number and message pre-filled.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("phone") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Recipient phone number"))
                }
                putJsonObject("message") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Text message body"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("phone"))
                add(JsonPrimitive("message"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val DIAL_PHONE_TOOL = Tool(
        name = "dial_phone",
        description = "Open the phone dialer pre-populated with a phone number.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("phone") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Phone number to dial"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("phone"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SET_ALARM_TOOL = Tool(
        name = "set_alarm",
        description = "Set an Android system alarm at a specific hour and minute.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("hour") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Hour of the day (0-23)"))
                }
                putJsonObject("minute") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Minute of the hour (0-59)"))
                }
                putJsonObject("message") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Optional alarm label or message"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("hour"))
                add(JsonPrimitive("minute"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SET_TIMER_TOOL = Tool(
        name = "set_timer",
        description = "Start a countdown timer for a specified duration in seconds.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("duration_seconds") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Duration in seconds"))
                }
                putJsonObject("message") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Optional timer label"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("duration_seconds"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // HARDWARE & LAUNCHER TOOLS
    // -------------------------------------------------------------------------

    val LAUNCH_APP_TOOL = Tool(
        name = "launch_app",
        description = "Launch or open an installed Android application (e.g. WhatsApp, Chrome, Obsidian, Termux, YouTube, Maps, Camera, Calculator, Settings, etc.)",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("app_name") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("The name of the app to launch (e.g. whatsapp, chrome, termux, camera)"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("app_name"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false, openWorldHint = true)
    )

    val BATTERY_INFO_TOOL = Tool(
        name = "get_battery_status",
        description = "Get the current device battery percentage and charging status",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {}
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val FLASHLIGHT_TOOL = Tool(
        name = "toggle_flashlight",
        description = "Turn the device flashlight / torch on or off",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("enable") {
                    put("type", JsonPrimitive("boolean"))
                    put("description", JsonPrimitive("True to turn flashlight ON, false to turn OFF"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("enable"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // FILESYSTEM TOOLS FOR OORTS WORKERS
    // -------------------------------------------------------------------------

    val READ_FILE_TOOL = Tool(
        name = "read_file",
        description = "Read the contents of a local text, code, or config file on the device filesystem.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("file_path") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Absolute or relative path to the file to read"))
                }
                putJsonObject("start_line") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Optional 1-based start line to read from"))
                }
                putJsonObject("max_lines") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Maximum number of lines to return (default 200)"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("file_path"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val WRITE_FILE_TOOL = Tool(
        name = "write_file",
        description = "Write or overwrite content to a local file on the device filesystem. Creates parent directories automatically.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("file_path") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Path to the file to write"))
                }
                putJsonObject("content") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Full text content to write"))
                }
                putJsonObject("append") {
                    put("type", JsonPrimitive("boolean"))
                    put("description", JsonPrimitive("If true, appends content instead of overwriting (default false)"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("file_path"))
                add(JsonPrimitive("content"))
            })
        },
        annotations = ToolAnnotations(destructiveHint = true, readOnlyHint = false)
    )

    val LIST_DIRECTORY_TOOL = Tool(
        name = "list_directory",
        description = "List files and subdirectories at a target path on the device, including sizes and modification timestamps.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("dir_path") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Path to directory to list. Defaults to app files dir if empty."))
                }
                putJsonObject("recursive") {
                    put("type", JsonPrimitive("boolean"))
                    put("description", JsonPrimitive("If true, lists subdirectories recursively up to 2 levels (default false)"))
                }
            }
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val FILE_SEARCH_TOOL = Tool(
        name = "file_search",
        description = "Search for files on the device filesystem matching a name pattern or extension.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("dir_path") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Directory to search within"))
                }
                putJsonObject("query") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Substring or extension to search for (e.g. '.kt', 'config', 'test')"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("query"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val DELETE_FILE_TOOL = Tool(
        name = "delete_file",
        description = "Delete a specific file from device storage. Requires high-level confirmation.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("file_path") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Path to the file to remove"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("file_path"))
            })
        },
        annotations = ToolAnnotations(destructiveHint = true, readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // SHELL EXECUTION TOOLS
    // -------------------------------------------------------------------------

    val RUN_COMMAND_TOOL = Tool(
        name = "run_command",
        description = "Execute a local shell or terminal command in the on-device sandbox. Captures exit code, stdout, and stderr.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("command") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Shell command to execute"))
                }
                putJsonObject("working_dir") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Optional working directory"))
                }
                putJsonObject("timeout_seconds") {
                    put("type", JsonPrimitive("integer"))
                    put("description", JsonPrimitive("Execution timeout in seconds (default 30)"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("command"))
            })
        },
        annotations = ToolAnnotations(destructiveHint = true, readOnlyHint = false)
    )

    // -------------------------------------------------------------------------
    // DEVICE TELEMETRY & BRIDGES
    // -------------------------------------------------------------------------

    val DEVICE_TELEMETRY_TOOL = Tool(
        name = "get_device_telemetry",
        description = "Get comprehensive live hardware metrics: available RAM, total RAM, internal storage free/total, battery level, charging status, and active network connection.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {}
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val CLIPBOARD_READ_TOOL = Tool(
        name = "clipboard_read",
        description = "Read current text content from the Android system clipboard.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {}
        },
        annotations = ToolAnnotations(readOnlyHint = true)
    )

    val CLIPBOARD_WRITE_TOOL = Tool(
        name = "clipboard_write",
        description = "Copy text to the Android system clipboard.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("text") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Text to copy to clipboard"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("text"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val SEND_NOTIFICATION_TOOL = Tool(
        name = "send_notification",
        description = "Send a local Android notification for high-priority agent alerts or milestone completions.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("title") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Notification title"))
                }
                putJsonObject("message") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Notification body text"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("title"))
                add(JsonPrimitive("message"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false)
    )

    val OPEN_URL_TOOL = Tool(
        name = "open_url",
        description = "Open an external web URL or URI intent in the default browser.",
        inputSchema = buildJsonObject {
            put("type", JsonPrimitive("object"))
            putJsonObject("properties") {
                putJsonObject("url") {
                    put("type", JsonPrimitive("string"))
                    put("description", JsonPrimitive("Web URL to open"))
                }
            }
            put("required", buildJsonArray {
                add(JsonPrimitive("url"))
            })
        },
        annotations = ToolAnnotations(readOnlyHint = false, openWorldHint = true)
    )

    // -------------------------------------------------------------------------
    // TOOL CATALOG REGISTRY
    // -------------------------------------------------------------------------

    fun getBuiltInTools(): List<QualifiedTool> = listOf(
        // Vision / Computer-Use
        QualifiedTool("builtin", "inspect_screen", INSPECT_SCREEN_TOOL),
        QualifiedTool("builtin", "tap_coordinates", TAP_COORDINATES_TOOL),
        QualifiedTool("builtin", "tap_element", TAP_ELEMENT_TOOL),
        QualifiedTool("builtin", "type_text", TYPE_TEXT_TOOL),
        QualifiedTool("builtin", "swipe", SWIPE_TOOL),
        QualifiedTool("builtin", "scroll", SCROLL_TOOL),
        QualifiedTool("builtin", "press_global_key", PRESS_GLOBAL_KEY_TOOL),

        // Hardware & System Settings
        QualifiedTool("builtin", "set_volume", SET_VOLUME_TOOL),
        QualifiedTool("builtin", "get_volume", GET_VOLUME_TOOL),
        QualifiedTool("builtin", "set_ringer_mode", SET_RINGER_MODE_TOOL),
        QualifiedTool("builtin", "media_control", MEDIA_CONTROL_TOOL),
        QualifiedTool("builtin", "open_connectivity_panel", OPEN_CONNECTIVITY_PANEL_TOOL),
        QualifiedTool("builtin", "open_hotspot_settings", OPEN_HOTSPOT_SETTINGS_TOOL),

        // Communications & Intents
        QualifiedTool("builtin", "send_whatsapp_message", SEND_WHATSAPP_MESSAGE_TOOL),
        QualifiedTool("builtin", "send_sms", SEND_SMS_TOOL),
        QualifiedTool("builtin", "dial_phone", DIAL_PHONE_TOOL),
        QualifiedTool("builtin", "set_alarm", SET_ALARM_TOOL),
        QualifiedTool("builtin", "set_timer", SET_TIMER_TOOL),

        // Hardware Controls
        QualifiedTool("builtin", "launch_app", LAUNCH_APP_TOOL),
        QualifiedTool("builtin", "get_battery_status", BATTERY_INFO_TOOL),
        QualifiedTool("builtin", "toggle_flashlight", FLASHLIGHT_TOOL),

        // Filesystem
        QualifiedTool("builtin", "read_file", READ_FILE_TOOL),
        QualifiedTool("builtin", "write_file", WRITE_FILE_TOOL),
        QualifiedTool("builtin", "list_directory", LIST_DIRECTORY_TOOL),
        QualifiedTool("builtin", "file_search", FILE_SEARCH_TOOL),
        QualifiedTool("builtin", "delete_file", DELETE_FILE_TOOL),

        // Shell
        QualifiedTool("builtin", "run_command", RUN_COMMAND_TOOL),

        // Telemetry & Bridges
        QualifiedTool("builtin", "get_device_telemetry", DEVICE_TELEMETRY_TOOL),
        QualifiedTool("builtin", "clipboard_read", CLIPBOARD_READ_TOOL),
        QualifiedTool("builtin", "clipboard_write", CLIPBOARD_WRITE_TOOL),
        QualifiedTool("builtin", "send_notification", SEND_NOTIFICATION_TOOL),
        QualifiedTool("builtin", "open_url", OPEN_URL_TOOL)
    )

    // -------------------------------------------------------------------------
    // EXECUTION DISPATCHER
    // -------------------------------------------------------------------------

    fun execute(context: Context, qualifiedName: String, arguments: JsonObject): CallToolResult =
        runBlocking { executeSuspend(context, qualifiedName, arguments) }

    suspend fun executeSuspend(context: Context, qualifiedName: String, arguments: JsonObject): CallToolResult {
        val simpleName = qualifiedName.substringAfter("::").substringAfter("__")
        return try {
            when (simpleName) {
                // 1. Accessibility & Computer-Use
                "inspect_screen" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility to allow screen inspection, taps, typing, and navigation.")),
                            isError = true
                        )
                    }
                    val elements = service.inspectScreen()
                    val output = buildString {
                        appendLine("Screen Inspection (${elements.size} interactive nodes found):")
                        elements.take(60).forEachIndexed { index, el ->
                            val desc = listOfNotNull(
                                el.text?.let { "text=\"$it\"" },
                                el.contentDescription?.let { "desc=\"$it\"" },
                                el.resourceId?.let { "id=\"$it\"" }
                            ).joinToString(", ")
                            val flags = listOfNotNull(
                                if (el.isClickable) "clickable" else null,
                                if (el.isEditable) "editable" else null,
                                if (el.isScrollable) "scrollable" else null
                            ).joinToString("|")
                            appendLine("[$index] bounds=${el.bounds} $desc [${flags.ifEmpty { "view" }}]")
                        }
                    }
                    CallToolResult(listOf(ContentBlock.Text(output.trimEnd())), isError = false)
                }

                "tap_coordinates" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility to allow taps.")),
                            isError = true
                        )
                    }
                    val x = (arguments["x"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val y = (arguments["y"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val ok = service.dispatchClick(x, y)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Tapped successfully at ($x, $y)" else "Tap gesture failed at ($x, $y)")),
                        isError = !ok
                    )
                }

                "tap_element" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility to allow clicking elements.")),
                            isError = true
                        )
                    }
                    val target = (arguments["target"] as? JsonPrimitive)?.content ?: ""
                    val ok = service.tapElement(target)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Clicked element '$target'" else "Could not find or click element '$target' on screen")),
                        isError = !ok
                    )
                }

                "type_text" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility to allow typing.")),
                            isError = true
                        )
                    }
                    val text = (arguments["text"] as? JsonPrimitive)?.content ?: ""
                    val ok = service.inputText(text)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Typed text into focused input field." else "Failed to type text. No active focused editable field found on screen.")),
                        isError = !ok
                    )
                }

                "swipe" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility.")),
                            isError = true
                        )
                    }
                    val startX = (arguments["start_x"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val startY = (arguments["start_y"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val endX = (arguments["end_x"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val endY = (arguments["end_y"] as? JsonPrimitive)?.content?.toFloatOrNull() ?: 0f
                    val duration = (arguments["duration_ms"] as? JsonPrimitive)?.content?.toLongOrNull() ?: 300L
                    val ok = service.dispatchSwipe(startX, startY, endX, endY, duration)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Swiped from ($startX, $startY) to ($endX, $endY)" else "Swipe gesture failed")),
                        isError = !ok
                    )
                }

                "scroll" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility.")),
                            isError = true
                        )
                    }
                    val direction = (arguments["direction"] as? JsonPrimitive)?.content ?: "down"
                    val ok = service.dispatchScroll(direction)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Scrolled $direction" else "Failed to scroll screen")),
                        isError = !ok
                    )
                }

                "press_global_key" -> {
                    val service = OortyAccessibilityService.instance
                    if (service == null) {
                        return CallToolResult(
                            listOf(ContentBlock.Text("Accessibility Service not enabled. Please enable Oorty in Android Settings -> Accessibility.")),
                            isError = true
                        )
                    }
                    val key = (arguments["key"] as? JsonPrimitive)?.content ?: ""
                    val ok = service.performGlobal(key)
                    CallToolResult(
                        listOf(ContentBlock.Text(if (ok) "Dispatched global key: $key" else "Failed to dispatch global key: $key")),
                        isError = !ok
                    )
                }

                // 2. Hardware & System Settings
                "set_volume" -> {
                    val percent = (arguments["volume_percent"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 50
                    val streamStr = (arguments["stream"] as? JsonPrimitive)?.content?.lowercase() ?: "media"
                    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

                    val streamType = when (streamStr) {
                        "ring" -> AudioManager.STREAM_RING
                        "alarm" -> AudioManager.STREAM_ALARM
                        "notification" -> AudioManager.STREAM_NOTIFICATION
                        "system" -> AudioManager.STREAM_SYSTEM
                        else -> AudioManager.STREAM_MUSIC
                    }
                    val max = audioManager.getStreamMaxVolume(streamType)
                    val target = ((percent / 100f) * max).roundToInt().coerceIn(0, max)
                    audioManager.setStreamVolume(streamType, target, AudioManager.FLAG_SHOW_UI)
                    CallToolResult(listOf(ContentBlock.Text("Set $streamStr volume to $percent% (level $target/$max)")), isError = false)
                }

                "get_volume" -> {
                    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val streamStr = (arguments["stream"] as? JsonPrimitive)?.content?.lowercase()

                    val report = if (streamStr != null) {
                        val streamType = when (streamStr) {
                            "ring" -> AudioManager.STREAM_RING
                            "alarm" -> AudioManager.STREAM_ALARM
                            "notification" -> AudioManager.STREAM_NOTIFICATION
                            "system" -> AudioManager.STREAM_SYSTEM
                            else -> AudioManager.STREAM_MUSIC
                        }
                        val cur = audioManager.getStreamVolume(streamType)
                        val max = audioManager.getStreamMaxVolume(streamType)
                        "$streamStr volume: $cur/$max (${(cur * 100 / max.coerceAtLeast(1))}%)"
                    } else {
                        val mediaCur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
                        val mediaMax = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                        val ringCur = audioManager.getStreamVolume(AudioManager.STREAM_RING)
                        val ringMax = audioManager.getStreamMaxVolume(AudioManager.STREAM_RING)
                        val alarmCur = audioManager.getStreamVolume(AudioManager.STREAM_ALARM)
                        val alarmMax = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM)
                        """
                            Audio Volume Status:
                            • Media: $mediaCur/$mediaMax (${(mediaCur * 100 / mediaMax.coerceAtLeast(1))}%)
                            • Ring: $ringCur/$ringMax (${(ringCur * 100 / ringMax.coerceAtLeast(1))}%)
                            • Alarm: $alarmCur/$alarmMax (${(alarmCur * 100 / alarmMax.coerceAtLeast(1))}%)
                            • Ringer Mode: ${when(audioManager.ringerMode) { AudioManager.RINGER_MODE_SILENT -> "Silent"; AudioManager.RINGER_MODE_VIBRATE -> "Vibrate"; else -> "Normal" }}
                        """.trimIndent()
                    }
                    CallToolResult(listOf(ContentBlock.Text(report)), isError = false)
                }

                "set_ringer_mode" -> {
                    val modeStr = (arguments["mode"] as? JsonPrimitive)?.content?.lowercase() ?: "normal"
                    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val ringerMode = when (modeStr) {
                        "silent" -> AudioManager.RINGER_MODE_SILENT
                        "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
                        else -> AudioManager.RINGER_MODE_NORMAL
                    }
                    audioManager.ringerMode = ringerMode
                    CallToolResult(listOf(ContentBlock.Text("Ringer mode set to $modeStr")), isError = false)
                }

                "media_control" -> {
                    val action = (arguments["action"] as? JsonPrimitive)?.content?.lowercase() ?: "play_pause"
                    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val keyCode = when (action) {
                        "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
                        "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
                        "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
                        "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
                        "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
                        else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                    }
                    audioManager.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
                    audioManager.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
                    CallToolResult(listOf(ContentBlock.Text("Dispatched media key: $action")), isError = false)
                }

                "open_connectivity_panel" -> {
                    val panel = (arguments["panel"] as? JsonPrimitive)?.content?.lowercase() ?: "internet"
                    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val panelAction = when (panel) {
                            "wifi" -> Settings.Panel.ACTION_WIFI
                            "volume" -> Settings.Panel.ACTION_VOLUME
                            "nfc" -> Settings.Panel.ACTION_NFC
                            else -> Settings.Panel.ACTION_INTERNET_CONNECTIVITY
                        }
                        Intent(panelAction).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    } else {
                        Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Opened $panel connectivity panel")), isError = false)
                }

                "open_hotspot_settings" -> {
                    val intent = Intent("android.settings.TETHER_SETTINGS").apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    try {
                        context.startActivity(intent)
                        CallToolResult(listOf(ContentBlock.Text("Opened Hotspot & Tethering settings")), isError = false)
                    } catch (e: Exception) {
                        try {
                            val wifiTether = Intent("android.settings.WIFI_TETHER_SETTINGS").apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            context.startActivity(wifiTether)
                            CallToolResult(listOf(ContentBlock.Text("Opened Wi-Fi Hotspot settings")), isError = false)
                        } catch (e2: Exception) {
                            val fallback = Intent(Settings.ACTION_WIRELESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            context.startActivity(fallback)
                            CallToolResult(listOf(ContentBlock.Text("Opened Wireless Settings (hotspot fallback)")), isError = false)
                        }
                    }
                }

                // 3. Communications & Direct Intents
                "send_whatsapp_message" -> {
                    val phone = (arguments["phone"] as? JsonPrimitive)?.content ?: ""
                    val message = (arguments["message"] as? JsonPrimitive)?.content ?: ""
                    val cleanPhone = phone.replace(Regex("[^0-9]"), "")
                    val encoded = URLEncoder.encode(message, "UTF-8")
                    val uri = Uri.parse("https://api.whatsapp.com/send?phone=$cleanPhone&text=$encoded")
                    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                        setPackage("com.whatsapp")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    try {
                        context.startActivity(intent)
                        CallToolResult(listOf(ContentBlock.Text("Opening WhatsApp chat with $phone...")), isError = false)
                    } catch (e: Exception) {
                        val genericIntent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        context.startActivity(genericIntent)
                        CallToolResult(listOf(ContentBlock.Text("Opening WhatsApp via browser intent for $phone...")), isError = false)
                    }
                }

                "send_sms" -> {
                    val phone = (arguments["phone"] as? JsonPrimitive)?.content ?: ""
                    val message = (arguments["message"] as? JsonPrimitive)?.content ?: ""
                    val uri = Uri.parse("smsto:$phone")
                    val intent = Intent(Intent.ACTION_SENDTO, uri).apply {
                        putExtra("sms_body", message)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Opened SMS composer for $phone")), isError = false)
                }

                "dial_phone" -> {
                    val phone = (arguments["phone"] as? JsonPrimitive)?.content ?: ""
                    val uri = Uri.parse("tel:$phone")
                    val intent = Intent(Intent.ACTION_DIAL, uri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Dialing $phone...")), isError = false)
                }

                "set_alarm" -> {
                    val hour = (arguments["hour"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 8
                    val minute = (arguments["minute"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 0
                    val message = (arguments["message"] as? JsonPrimitive)?.content ?: "Oorty Alarm"

                    val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                        putExtra(AlarmClock.EXTRA_HOUR, hour)
                        putExtra(AlarmClock.EXTRA_MINUTES, minute)
                        putExtra(AlarmClock.EXTRA_MESSAGE, message)
                        putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Set alarm for %02d:%02d ('$message')".format(hour, minute))), isError = false)
                }

                "set_timer" -> {
                    val duration = (arguments["duration_seconds"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 60
                    val message = (arguments["message"] as? JsonPrimitive)?.content ?: "Oorty Timer"

                    val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                        putExtra(AlarmClock.EXTRA_LENGTH, duration)
                        putExtra(AlarmClock.EXTRA_MESSAGE, message)
                        putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Started timer for ${duration}s ('$message')")), isError = false)
                }

                // 4. Hardware & Launcher
                "launch_app" -> {
                    val appName = (arguments["app_name"] as? JsonPrimitive)?.content ?: ""
                    val result = DeviceAutomator.launchApp(context, appName)
                    CallToolResult(listOf(ContentBlock.Text(result)), isError = false)
                }
                "get_battery_status" -> {
                    val result = DeviceAutomator.getBatteryInfo(context)
                    CallToolResult(listOf(ContentBlock.Text(result)), isError = false)
                }
                "toggle_flashlight" -> {
                    val enable = (arguments["enable"] as? JsonPrimitive)?.content?.toBooleanStrictOrNull() ?: true
                    val result = DeviceAutomator.toggleFlashlight(context, enable)
                    CallToolResult(listOf(ContentBlock.Text(result)), isError = false)
                }

                // 5. Filesystem (strictly path-jailed inside filesDir/workspace via LocalWorkspaceManager)
                "read_file" -> {
                    val path = (arguments["file_path"] as? JsonPrimitive)?.content ?: ""
                    val startLine = (arguments["start_line"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 1
                    val maxLines = (arguments["max_lines"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 200

                    val workspace = LocalWorkspaceManager(context)
                    workspace.resolveSafe(path)
                    val slice = workspace.readFileSlice(path, startLine = startLine, maxLines = maxLines)
                    val output = buildString {
                        appendLine("File: ${slice.relativePath} (${slice.totalLines} total lines)")
                        slice.lines.forEachIndexed { idx, line ->
                            appendLine("${slice.startLine + idx}: $line")
                        }
                    }
                    CallToolResult(listOf(ContentBlock.Text(output.trimEnd())), isError = false)
                }

                "write_file" -> {
                    val path = (arguments["file_path"] as? JsonPrimitive)?.content ?: ""
                    val content = (arguments["content"] as? JsonPrimitive)?.content ?: ""
                    val append = (arguments["append"] as? JsonPrimitive)?.content?.toBooleanStrictOrNull() ?: false

                    val workspace = LocalWorkspaceManager(context)
                    workspace.resolveSafe(path)
                    val file = workspace.writeFileAtomic(path, content, append = append)
                    val rel = workspace.relativePathOf(file)
                    CallToolResult(
                        listOf(ContentBlock.Text("Successfully wrote ${content.length} characters to $rel (size: ${file.length()} bytes)")),
                        isError = false
                    )
                }

                "list_directory" -> {
                    val path = (arguments["dir_path"] as? JsonPrimitive)?.content.orEmpty()
                    val recursive = (arguments["recursive"] as? JsonPrimitive)?.content?.toBooleanStrictOrNull() ?: false

                    val workspace = LocalWorkspaceManager(context)
                    val dir = workspace.resolveSafe(path)
                    if (!dir.exists() || !dir.isDirectory) {
                        return CallToolResult(listOf(ContentBlock.Text("Error: Directory not found or not a directory: ${workspace.relativePathOf(dir)}")), isError = true)
                    }

                    val entries = workspace.listTree(path, recursive = recursive, maxDepth = if (recursive) 2 else 0)
                    val sb = StringBuilder("Directory: ${workspace.relativePathOf(dir)}\n")
                    entries.forEach { entry ->
                        val type = if (entry.isDirectory) "[DIR]" else "[FILE]"
                        val size = if (!entry.isDirectory) " (${entry.sizeBytes} B)" else ""
                        sb.appendLine("$type ${entry.relativePath}$size")
                    }
                    CallToolResult(listOf(ContentBlock.Text(sb.toString().trimEnd())), isError = false)
                }

                "file_search" -> {
                    val path = (arguments["dir_path"] as? JsonPrimitive)?.content.orEmpty()
                    val query = (arguments["query"] as? JsonPrimitive)?.content ?: ""

                    val workspace = LocalWorkspaceManager(context)
                    val root = workspace.resolveSafe(path)
                    val matches = workspace.listTree(path, recursive = true, maxDepth = 4)
                        .filter { it.name.contains(query, ignoreCase = true) }
                        .map { "${if (it.isDirectory) "[DIR] " else "[FILE]"} ${it.relativePath} (${it.sizeBytes} B)" }

                    val text = if (matches.isEmpty()) {
                        "No files found matching '$query' under ${workspace.relativePathOf(root)}"
                    } else {
                        "Found ${matches.size} match(es) for '$query':\n" + matches.take(50).joinToString("\n")
                    }
                    CallToolResult(listOf(ContentBlock.Text(text)), isError = false)
                }

                "delete_file" -> {
                    val path = (arguments["file_path"] as? JsonPrimitive)?.content ?: ""
                    val workspace = LocalWorkspaceManager(context)
                    val file = workspace.resolveSafe(path)
                    if (!file.exists()) {
                        return CallToolResult(listOf(ContentBlock.Text("File does not exist: ${workspace.relativePathOf(file)}")), isError = true)
                    }
                    val deleted = workspace.deleteSafe(path)
                    if (deleted) {
                        CallToolResult(listOf(ContentBlock.Text("File deleted successfully: ${workspace.relativePathOf(file)}")), isError = false)
                    } else {
                        CallToolResult(listOf(ContentBlock.Text("Failed to delete file: ${workspace.relativePathOf(file)}")), isError = true)
                    }
                }

                // 6. Shell Execution (persistent POSIX PTY session via OortyPtyBridge)
                "run_command" -> {
                    val cmd = (arguments["command"] as? JsonPrimitive)?.content ?: ""
                    val workspace = LocalWorkspaceManager(context)
                    val workingDirArg = (arguments["working_dir"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }
                    val workingDir = workingDirArg?.let { workspace.resolveSafe(it) }
                    val timeout = (arguments["timeout_seconds"] as? JsonPrimitive)?.content?.toLongOrNull() ?: 30L

                    val ptyResult = OortyPtyBridge.getInstance(context).execInPersistentShell(
                        sessionId = OortyPtyBridge.DEFAULT_AGENT_SESSION_ID,
                        cmd = cmd,
                        timeoutMs = (timeout.coerceAtLeast(1L)) * 1000L,
                        workingDir = workingDir
                    )
                    CallToolResult(
                        listOf(ContentBlock.Text("Exit Code: ${ptyResult.exitCode}\n${ptyResult.output}")),
                        isError = ptyResult.exitCode != 0
                    )
                }

                // 7. Telemetry & Bridges
                "get_device_telemetry" -> {
                    val actManager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
                    val memInfo = ActivityManager.MemoryInfo()
                    actManager?.getMemoryInfo(memInfo)

                    val availRamMb = memInfo.availMem / (1024 * 1024)
                    val totalRamMb = memInfo.totalMem / (1024 * 1024)

                    val stat = StatFs(Environment.getDataDirectory().path)
                    val availStorageGb = (stat.availableBlocksLong * stat.blockSizeLong) / (1024 * 1024 * 1024)
                    val totalStorageGb = (stat.blockCountLong * stat.blockSizeLong) / (1024 * 1024 * 1024)

                    val connManager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                    val network = connManager?.activeNetwork
                    val caps = connManager?.getNetworkCapabilities(network)
                    val networkType = when {
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "WiFi"
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "Cellular"
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "Ethernet"
                        else -> "Offline / None"
                    }

                    val batteryStatus = DeviceAutomator.getBatteryInfo(context)

                    val report = """
                        Device Telemetry:
                        • RAM: ${availRamMb}MB free / ${totalRamMb}MB total (${(availRamMb * 100 / totalRamMb.coerceAtLeast(1))}% free)
                        • Internal Storage: ${availStorageGb}GB free / ${totalStorageGb}GB total
                        • Battery: $batteryStatus
                        • Network Connection: $networkType
                        • OS: Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})
                        • Device Model: ${Build.MANUFACTURER} ${Build.MODEL}
                    """.trimIndent()

                    CallToolResult(listOf(ContentBlock.Text(report)), isError = false)
                }

                "clipboard_read" -> {
                    val clipManager = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val text = clipManager?.primaryClip?.getItemAt(0)?.text?.toString() ?: ""
                    CallToolResult(listOf(ContentBlock.Text("Clipboard text: $text")), isError = false)
                }

                "clipboard_write" -> {
                    val text = (arguments["text"] as? JsonPrimitive)?.content ?: ""
                    val clipManager = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val clip = ClipData.newPlainText("Oorty Agent Clip", text)
                    clipManager?.setPrimaryClip(clip)
                    CallToolResult(listOf(ContentBlock.Text("Copied ${text.length} characters to clipboard.")), isError = false)
                }

                "send_notification" -> {
                    val title = (arguments["title"] as? JsonPrimitive)?.content ?: "Oorty Swarm Alert"
                    val message = (arguments["message"] as? JsonPrimitive)?.content ?: ""

                    val notifManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    val channelId = "oorty_swarm_channel"

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notifManager != null) {
                        val channel = NotificationChannel(
                            channelId,
                            "Oorty Swarm Notifications",
                            NotificationManager.IMPORTANCE_HIGH
                        )
                        notifManager.createNotificationChannel(channel)
                    }

                    val notification = NotificationCompat.Builder(context, channelId)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle(title)
                        .setContentText(message)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setAutoCancel(true)
                        .build()

                    notifManager?.notify((System.currentTimeMillis() % 10000).toInt(), notification)
                    CallToolResult(listOf(ContentBlock.Text("Notification sent: '$title'")), isError = false)
                }

                "open_url" -> {
                    val url = (arguments["url"] as? JsonPrimitive)?.content ?: ""
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    CallToolResult(listOf(ContentBlock.Text("Opened URL: $url")), isError = false)
                }

                else -> CallToolResult(listOf(ContentBlock.Text("Unknown device tool: $qualifiedName")), isError = true)
            }
        } catch (t: Throwable) {
            CallToolResult(listOf(ContentBlock.Text("Tool execution error ($qualifiedName): ${t.message}")), isError = true)
        }
    }

    fun executeShell(context: Context, cmd: String, workingDir: File? = null, timeoutSeconds: Long = 30L): Pair<Int, String> {
        val workspace = LocalWorkspaceManager(context)
        val jailedDir = workingDir?.let { workspace.resolveSafe(it.absolutePath) }
        val result = OortyPtyBridge.getInstance(context).execInPersistentShellBlocking(
            sessionId = OortyPtyBridge.DEFAULT_AGENT_SESSION_ID,
            cmd = cmd,
            timeoutMs = (timeoutSeconds.coerceAtLeast(1L)) * 1000L,
            workingDir = jailedDir
        )
        return result.exitCode to result.output
    }
}
