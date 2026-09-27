package oorty.sednium.app.sync

import java.security.MessageDigest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Canonical JSON 仅接受 kotlinx.serialization 的有限 JSON 树，避免把任意对象图带入哈希。 */
object CanonicalJson {
    fun canonicalize(value: JsonElement): String = buildString { appendCanonical(this, value) }

    fun sha256(value: JsonElement): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(canonicalize(value).toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun sha256(value: String): String = sha256(SyncJson.parseToJsonElement(value))

    private fun appendCanonical(out: StringBuilder, value: JsonElement) {
        when (value) {
            is JsonNull -> out.append("null")
            is JsonPrimitive -> {
                if (value.isString) {
                    appendQuoted(out, value.content)
                } else {
                    if (value.content == "NaN" || value.content == "Infinity" || value.content == "-Infinity") {
                        throw IllegalArgumentException("canonical JSON requires finite numbers")
                    }
                    out.append(value.content)
                }
            }
            is JsonArray -> {
                out.append('[')
                value.forEachIndexed { index, item ->
                    if (index > 0) out.append(',')
                    appendCanonical(out, item)
                }
                out.append(']')
            }
            is JsonObject -> {
                out.append('{')
                value.entries.sortedBy { it.key }.forEachIndexed { index, (key, item) ->
                    if (index > 0) out.append(',')
                    appendQuoted(out, key)
                    out.append(':')
                    appendCanonical(out, item)
                }
                out.append('}')
            }
        }
    }

    private fun appendQuoted(out: StringBuilder, value: String) {
        out.append('"')
        value.forEach { character ->
            when (character) {
                '\\' -> out.append("\\\\")
                '"' -> out.append("\\\"")
                '\b' -> out.append("\\b")
                '\u000C' -> out.append("\\f")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (character.code < 0x20) {
                    out.append("\\u").append(character.code.toString(16).padStart(4, '0'))
                } else {
                    out.append(character)
                }
            }
        }
        out.append('"')
    }
}
