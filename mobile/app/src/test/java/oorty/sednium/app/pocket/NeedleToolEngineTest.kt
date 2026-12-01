package oorty.sednium.app.pocket

import androidx.test.core.app.ApplicationProvider
import oorty.sednium.app.mcp.DeviceTools
import oorty.sednium.app.mcp.LlmTool
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE)
class NeedleToolEngineTest {

    private lateinit var needleEngine: NeedleToolEngine
    private lateinit var tools: List<LlmTool>

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        needleEngine = NeedleToolEngine(context)
        tools = DeviceTools.getBuiltInTools().map {
            LlmTool(
                qualifiedName = it.qualifiedName,
                description = it.tool.description,
                parameters = it.tool.inputSchema
            )
        }
    }

    @Test
    fun testParseExplicitJsonToolCall() {
        val jsonPrompt = """
            ```json
            {"call": "run_command", "arguments": {"command": "git status"}}
            ```
        """.trimIndent()

        val calls = needleEngine.parseToolCalls(jsonPrompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::run_command", calls[0].qualifiedName)
        assertEquals("git status", calls[0].arguments["command"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentToggleFlashlight() {
        val prompt = "Please turn on the flashlight for me"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::toggle_flashlight", calls[0].qualifiedName)
        assertEquals("true", calls[0].arguments["enable"]?.toString())
    }

    @Test
    fun testExtractIntentBatteryStatus() {
        val prompt = "What is the battery level right now?"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::get_battery_status", calls[0].qualifiedName)
    }

    @Test
    fun testExtractIntentDeviceTelemetry() {
        val prompt = "Check device specs and ram usage telemetry"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::get_device_telemetry", calls[0].qualifiedName)
    }

    @Test
    fun testExtractIntentLaunchApp() {
        val prompt = "launch Obsidian"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::launch_app", calls[0].qualifiedName)
        assertEquals("Obsidian", calls[0].arguments["app_name"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentReadFile() {
        val prompt = "read file /data/user/0/app/config.json"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::read_file", calls[0].qualifiedName)
        assertEquals("/data/user/0/app/config.json", calls[0].arguments["file_path"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentWriteFile() {
        val prompt = "write file notes.txt with content Hello Sednium"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::write_file", calls[0].qualifiedName)
        assertEquals("notes.txt", calls[0].arguments["file_path"]?.toString()?.trim('"'))
        assertEquals("Hello Sednium", calls[0].arguments["content"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentListDirectory() {
        val prompt = "ls /sdcard/Documents"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::list_directory", calls[0].qualifiedName)
        assertEquals("/sdcard/Documents", calls[0].arguments["dir_path"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentFileSearch() {
        val prompt = "search file gradle"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::file_search", calls[0].qualifiedName)
        assertEquals("gradle", calls[0].arguments["query"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentDeleteFile() {
        val prompt = "delete file /tmp/junk.log"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::delete_file", calls[0].qualifiedName)
        assertEquals("/tmp/junk.log", calls[0].arguments["file_path"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentRunCommand() {
        val prompt = "run command ls -la /data"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::run_command", calls[0].qualifiedName)
        assertEquals("ls -la /data", calls[0].arguments["command"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentClipboardReadAndWrite() {
        val promptWrite = "copy to clipboard SecretAuthKey123"
        val callsWrite = needleEngine.parseToolCalls(promptWrite, tools)
        assertEquals(1, callsWrite.size)
        assertEquals("builtin::clipboard_write", callsWrite[0].qualifiedName)
        assertEquals("SecretAuthKey123", callsWrite[0].arguments["text"]?.toString()?.trim('"'))

        val promptRead = "read clipboard"
        val callsRead = needleEngine.parseToolCalls(promptRead, tools)
        assertEquals(1, callsRead.size)
        assertEquals("builtin::clipboard_read", callsRead[0].qualifiedName)
    }

    @Test
    fun testExtractIntentSendNotification() {
        val prompt = "send notification Swarm task finished successfully"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::send_notification", calls[0].qualifiedName)
        assertEquals("Swarm task finished successfully", calls[0].arguments["message"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentOpenUrl() {
        val prompt = "browse https://huggingface.co/cactus-compute"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::open_url", calls[0].qualifiedName)
        assertEquals("https://huggingface.co/cactus-compute", calls[0].arguments["url"]?.toString()?.trim('"'))
    }

@Test
    fun testExtractIntentSetVolume() {
        val prompt = "set media volume to 80%"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::set_volume", calls[0].qualifiedName)
        assertEquals("80", calls[0].arguments["volume_percent"]?.toString())
    }

    @Test
    fun testExtractIntentMediaControl() {
        val prompt = "pause music"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::media_control", calls[0].qualifiedName)
        assertEquals("pause", calls[0].arguments["action"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentHotspotSettings() {
        val prompt = "turn on hotspot"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::open_hotspot_settings", calls[0].qualifiedName)
    }

    @Test
    fun testExtractIntentGlobalNavigation() {
        val prompt = "press back"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::press_global_key", calls[0].qualifiedName)
        assertEquals("back", calls[0].arguments["key"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentTapElement() {
        val prompt = "tap Submit Button"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::tap_element", calls[0].qualifiedName)
        assertEquals("Submit Button", calls[0].arguments["target"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentTypeText() {
        val prompt = "type admin@oorty.org"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::type_text", calls[0].qualifiedName)
        assertEquals("admin@oorty.org", calls[0].arguments["text"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentScroll() {
        val prompt = "scroll down"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::scroll", calls[0].qualifiedName)
        assertEquals("down", calls[0].arguments["direction"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentWhatsApp() {
        val prompt = "send whatsapp to +1234567890 saying hello world"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::send_whatsapp_message", calls[0].qualifiedName)
        assertEquals("+1234567890", calls[0].arguments["phone"]?.toString()?.trim('"'))
        assertEquals("hello world", calls[0].arguments["message"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentDialPhone() {
        val prompt = "dial 911"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::dial_phone", calls[0].qualifiedName)
        assertEquals("911", calls[0].arguments["phone"]?.toString()?.trim('"'))
    }

    @Test
    fun testExtractIntentSetAlarm() {
        val prompt = "set alarm for 07:30"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::set_alarm", calls[0].qualifiedName)
        assertEquals("7", calls[0].arguments["hour"]?.toString())
        assertEquals("30", calls[0].arguments["minute"]?.toString())
    }

    @Test
    fun testExtractIntentInspectScreen() {
        val prompt = "inspect screen now"
        val calls = needleEngine.parseToolCalls(prompt, tools)
        assertEquals(1, calls.size)
        assertEquals("builtin::inspect_screen", calls[0].qualifiedName)
    }
}
