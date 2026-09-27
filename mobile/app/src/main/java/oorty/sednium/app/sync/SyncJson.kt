package oorty.sednium.app.sync

import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer

/**
 * 迁移协议的唯一 JSON 入口；不能把 ignoreUnknownKeys 打开，否则未知字段会绕过 allowlist。
 */
object SyncJson {
    val instance: Json = Json {
        ignoreUnknownKeys = false
        isLenient = false
        allowStructuredMapKeys = false
        encodeDefaults = true
        explicitNulls = false
    }

    fun parseToJsonElement(value: String) = instance.parseToJsonElement(value)

    inline fun <reified T> decodeFromString(value: String): T = instance.decodeFromString(value)

    inline fun <reified T> encodeToString(value: T): String = instance.encodeToString(serializer(), value)
}
