package oorty.sednium.app.aif

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * Orbital attention ring tiers matching AIF v4.1 (`AIF/src/orbital.rs`).
 */
@Serializable
enum class OrbitalRing {
    @SerialName("INT16_CORE")
    INT16_CORE,

    @SerialName("INT8_RING")
    INT8_RING,

    @SerialName("INT2_CRUST")
    INT2_CRUST;

    companion object {
        fun fromImportance(importance: Double): OrbitalRing = when {
            importance >= 0.7 -> INT16_CORE
            importance >= 0.3 -> INT8_RING
            else -> INT2_CRUST
        }
    }
}

/**
 * Per-block index metadata stored inside the authenticated AIF header.
 */
@Serializable
data class AifBlockEntry(
    val ring: OrbitalRing,
    val offset: Long,
    val size: Long,
    val salt: String,
    @SerialName("mac_tag")
    val macTag: String,
    val importance: Double,
    val timestamp: Long,
    @SerialName("topic_tags")
    val topicTags: List<String> = emptyList(),
    val metadata: JsonElement = JsonObject(emptyMap())
)

/**
 * Directed synaptic graph edge between blocks (or cross-file hashes).
 */
@Serializable
data class AifGraphLink(
    val source: String,
    val target: String,
    val relationship: String,
    @SerialName("parent_file_hash")
    val parentFileHash: String? = null
)

/**
 * Authenticated JSON header of an AIF v4.1 / v3 `.ai` binary envelope.
 */
@Serializable
data class AifHeader(
    @SerialName("format_version")
    val formatVersion: String = "AIF_V4",
    @SerialName("project_id")
    val projectId: String,
    @SerialName("model_id")
    val modelId: String,
    @SerialName("global_metadata")
    val globalMetadata: JsonElement = JsonObject(emptyMap()),
    @SerialName("block_index_map")
    val blockIndexMap: Map<String, AifBlockEntry> = emptyMap(),
    @SerialName("graph_links")
    val graphLinks: List<AifGraphLink> = emptyList()
)

/**
 * Summary returned by sub-millisecond header-only inspection of a `.ai` file.
 */
@Serializable
data class AifInspectionSummary(
    val filePath: String,
    val fileName: String,
    val fileSizeBytes: Long,
    val formatVersion: String = "",
    val projectId: String = "",
    val modelId: String = "",
    val totalBlocks: Int = 0,
    val coreCount: Int = 0,
    val ringCount: Int = 0,
    val crustCount: Int = 0,
    val graphLinkCount: Int = 0,
    val verified: Boolean = false,
    val errorMessage: String? = null,
    val header: AifHeader? = null
)

/**
 * Search hit returned by querying encrypted `.ai` memory blocks.
 */
@Serializable
data class AifSearchHit(
    val filePath: String,
    val blockId: String,
    val ring: OrbitalRing,
    val importance: Double,
    val timestamp: Long,
    val topicTags: List<String> = emptyList(),
    val summary: String = "",
    val text: String = "",
    val score: Double = 0.0
)

/**
 * Decrypted block payload paired with its authenticated header index entry.
 */
data class AifDecryptedBlock(
    val blockId: String,
    val entry: AifBlockEntry,
    val payload: JsonElement,
    val textPreview: String
)
