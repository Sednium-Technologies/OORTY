package oorty.sednium.app.pocket

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.nio.charset.StandardCharsets
import java.text.Normalizer
import java.util.Locale

data class TokenizedText(
    val inputIds: LongArray,
    val attentionMask: LongArray
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is TokenizedText) return false
        return inputIds.contentEquals(other.inputIds) && attentionMask.contentEquals(other.attentionMask)
    }

    override fun hashCode(): Int {
        return 31 * inputIds.contentHashCode() + attentionMask.contentHashCode()
    }
}

interface NyxTextTokenizer {
    fun encode(text: String): TokenizedText
}

/**
 * Byte-level CLIP BPE tokenizer compatible with HuggingFace `openai/clip-vit-base-patch32`
 * `tokenizer.json` (max_length = 24, BOS = 49406, EOS/PAD = 49407).
 */
class ClipBpeTokenizer(
    private val vocab: Map<String, Int>,
    merges: List<Pair<String, String>>,
    val maxLength: Int = DEFAULT_MAX_LENGTH,
    val bosTokenId: Int = DEFAULT_BOS_ID,
    val eosTokenId: Int = DEFAULT_EOS_ID,
    val padTokenId: Int = DEFAULT_EOS_ID,
    private val endOfWordSuffix: String = "</w>"
) : NyxTextTokenizer {

    companion object {
        const val DEFAULT_MAX_LENGTH = 24
        const val DEFAULT_BOS_ID = 49406
        const val DEFAULT_EOS_ID = 49407
        private const val BOS_TOKEN = "<|startoftext|>"
        private const val EOS_TOKEN = "<|endoftext|>"

        private val TOKEN_SPLIT_REGEX = Regex(
            """<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+"""
        )
        private val WHITESPACE_REGEX = Regex("""\s+""")

        private val BYTE_TO_UNICODE: Array<String> by lazy { buildByteToUnicodeTable() }

        private fun buildByteToUnicodeTable(): Array<String> {
            val bs = mutableListOf<Int>()
            for (b in 33..126) bs.add(b)
            for (b in 161..172) bs.add(b)
            for (b in 174..255) bs.add(b)
            val cs = bs.toMutableList()
            var n = 0
            for (b in 0..255) {
                if (b !in bs) {
                    bs.add(b)
                    cs.add(256 + n)
                    n++
                }
            }
            val table = Array(256) { "" }
            for (i in bs.indices) {
                table[bs[i]] = cs[i].toChar().toString()
            }
            return table
        }

        fun fromJsonFile(file: File, maxLength: Int = DEFAULT_MAX_LENGTH): ClipBpeTokenizer {
            if (!file.isFile) {
                throw NyxMissingArtifactException(
                    "CLIP tokenizer.json not found at ${file.absolutePath}",
                    missingArtifact = file.name
                )
            }
            return fromJsonString(file.readText(StandardCharsets.UTF_8), maxLength)
        }

        fun fromJsonString(jsonText: String, maxLength: Int = DEFAULT_MAX_LENGTH): ClipBpeTokenizer {
            val root = Json { ignoreUnknownKeys = true }.parseToJsonElement(jsonText).jsonObject
            val model = root["model"]?.jsonObject
                ?: throw IllegalArgumentException("Invalid CLIP tokenizer.json: missing 'model' object")
            val vocabObj = model["vocab"]?.jsonObject
                ?: throw IllegalArgumentException("Invalid CLIP tokenizer.json: missing 'model.vocab'")

            val vocab = HashMap<String, Int>(vocabObj.size * 2)
            for ((k, v) in vocabObj) {
                vocab[k] = v.jsonPrimitive.int
            }

            var bosId = vocab[BOS_TOKEN] ?: DEFAULT_BOS_ID
            var eosId = vocab[EOS_TOKEN] ?: DEFAULT_EOS_ID
            (root["added_tokens"] as? JsonArray)?.forEach { elem ->
                val obj = elem.jsonObject
                val content = obj["content"]?.jsonPrimitive?.content ?: return@forEach
                val id = obj["id"]?.jsonPrimitive?.intOrNull ?: return@forEach
                vocab[content] = id
                when (content) {
                    BOS_TOKEN -> bosId = id
                    EOS_TOKEN -> eosId = id
                }
            }

            val mergesArr = model["merges"]?.jsonArray ?: JsonArray(emptyList())
            val merges = ArrayList<Pair<String, String>>(mergesArr.size)
            for (item in mergesArr) {
                if (item is JsonPrimitive) {
                    val parts = item.content.split(" ")
                    if (parts.size == 2) merges.add(parts[0] to parts[1])
                } else if (item is JsonArray && item.size == 2) {
                    merges.add(item[0].jsonPrimitive.content to item[1].jsonPrimitive.content)
                }
            }

            val eow = (model["end_of_word_suffix"] as? JsonPrimitive)?.content ?: "</w>"
            return ClipBpeTokenizer(
                vocab = vocab,
                merges = merges,
                maxLength = maxLength,
                bosTokenId = bosId,
                eosTokenId = eosId,
                padTokenId = eosId,
                endOfWordSuffix = eow
            )
        }
    }

    private val bpeRanks: Map<Pair<String, String>, Int> = merges.withIndex().associate { it.value to it.index }
    private val cache = HashMap<String, List<String>>()

    private fun normalize(text: String): String {
        val nfc = Normalizer.normalize(text, Normalizer.Form.NFC)
        return WHITESPACE_REGEX.replace(nfc, " ").lowercase(Locale.US)
    }

    private fun bpe(token: String): List<String> {
        cache[token]?.let { return it }

        val bytes = token.toByteArray(StandardCharsets.UTF_8)
        if (bytes.isEmpty()) return emptyList()

        val chars = ArrayList<String>(bytes.size)
        for (i in bytes.indices) {
            val mapped = BYTE_TO_UNICODE[bytes[i].toInt() and 0xFF]
            chars.add(if (i == bytes.lastIndex) mapped + endOfWordSuffix else mapped)
        }

        var word: List<String> = chars
        while (word.size > 1) {
            var bestPair: Pair<String, String>? = null
            var bestRank = Int.MAX_VALUE
            for (i in 0 until word.size - 1) {
                val pair = word[i] to word[i + 1]
                val rank = bpeRanks[pair]
                if (rank != null && rank < bestRank) {
                    bestRank = rank
                    bestPair = pair
                }
            }
            if (bestPair == null) break

            val (first, second) = bestPair
            val merged = ArrayList<String>(word.size)
            var i = 0
            while (i < word.size) {
                if (i < word.size - 1 && word[i] == first && word[i + 1] == second) {
                    merged.add(first + second)
                    i += 2
                } else {
                    merged.add(word[i])
                    i += 1
                }
            }
            word = merged
        }

        cache[token] = word
        return word
    }

    fun tokenizeToIds(text: String): IntArray {
        val normalized = normalize(text)
        val out = ArrayList<Int>()
        for (match in TOKEN_SPLIT_REGEX.findAll(normalized)) {
            val raw = match.value
            if (raw == BOS_TOKEN) {
                out.add(bosTokenId)
                continue
            }
            if (raw == EOS_TOKEN) {
                out.add(eosTokenId)
                continue
            }
            for (piece in bpe(raw)) {
                out.add(vocab[piece] ?: eosTokenId)
            }
        }
        return out.toIntArray()
    }

    override fun encode(text: String): TokenizedText {
        val contentIds = tokenizeToIds(text)
        val maxContent = (maxLength - 2).coerceAtLeast(0)
        val usedContent = minOf(contentIds.size, maxContent)
        val seqLen = 1 + usedContent + 1

        val inputIds = LongArray(maxLength) { padTokenId.toLong() }
        val attentionMask = LongArray(maxLength) { 0L }

        inputIds[0] = bosTokenId.toLong()
        attentionMask[0] = 1L
        for (i in 0 until usedContent) {
            inputIds[1 + i] = contentIds[i].toLong()
            attentionMask[1 + i] = 1L
        }
        if (1 + usedContent < maxLength) {
            inputIds[1 + usedContent] = eosTokenId.toLong()
            attentionMask[1 + usedContent] = 1L
        }

        return TokenizedText(inputIds = inputIds, attentionMask = attentionMask)
    }
}

/**
 * SentencePiece Unigram tokenizer compatible with `google/siglip-base-patch16-224`
 * (`space_36m/tokenizer.json`: pad = 64, keep = 32, eos = pad = 1, unk = 2, byte_fallback = true).
 */
class SiglipTokenizer(
    private val pieces: List<String>,
    private val scores: DoubleArray,
    val padLength: Int = DEFAULT_PAD_LENGTH,
    val keepLength: Int = DEFAULT_KEEP_LENGTH,
    val padTokenId: Int = DEFAULT_EOS_ID,
    val eosTokenId: Int = DEFAULT_EOS_ID,
    val unkTokenId: Int = DEFAULT_UNK_ID,
    val byteFallback: Boolean = true
) : NyxTextTokenizer {

    private class TrieNode {
        val children = HashMap<Char, TrieNode>()
        var tokenId: Int = -1
    }

    private val pieceToId: Map<String, Int>
    private val byteTokenIds: IntArray
    private val trieRoot = TrieNode()

    init {
        val map = HashMap<String, Int>(pieces.size * 2)
        for (id in pieces.indices) {
            val piece = pieces[id]
            map.putIfAbsent(piece, id)
            if (piece.isNotEmpty() && id != padTokenId && id != eosTokenId && id != unkTokenId && !isByteToken(piece)) {
                var node = trieRoot
                for (ch in piece) {
                    node = node.children.getOrPut(ch) { TrieNode() }
                }
                if (node.tokenId < 0) {
                    node.tokenId = id
                }
            }
        }
        pieceToId = map
        byteTokenIds = IntArray(256) { b ->
            val key = String.format(Locale.US, "<0x%02X>", b)
            map[key] ?: unkTokenId
        }
    }

    companion object {
        const val DEFAULT_PAD_LENGTH = 64
        const val DEFAULT_KEEP_LENGTH = 32
        const val DEFAULT_PAD_ID = 1
        const val DEFAULT_EOS_ID = 1
        const val DEFAULT_UNK_ID = 2
        const val PROMPT_PREFIX = "pixel art icon of a "
        private const val METASPACE = '\u2581'

        private val PUNCT_REGEX = Regex("""[!"#$%&'()*+,\-.:;=?@\[\\\]^_`{|}~]""")
        private val WHITESPACE_REGEX = Regex("""\s+""")
        private val MULTI_SPACE_REGEX = Regex(""" {2,}""")

        private fun isByteToken(piece: String): Boolean {
            return piece.length == 6 && piece.startsWith("<0x") && piece.endsWith(">")
        }

        fun wrapPrompt(prompt: String): String {
            val text = prompt.trim()
            if (text.isEmpty()) return ""
            val lowered = text.lowercase(Locale.US)
            if (lowered.startsWith("pixel art icon of ") || lowered.contains(" style pixel art icon of ")) {
                return text
            }
            return "$PROMPT_PREFIX$text"
        }

        fun buildTextMask(attentionMask: LongArray, maxTokens: Int = DEFAULT_KEEP_LENGTH): BooleanArray {
            require(maxTokens > 0) { "maxTokens must be positive, got $maxTokens" }
            val mask = BooleanArray(maxTokens)
            val keep = minOf(maxTokens, attentionMask.size)
            for (i in 0 until keep) {
                mask[i] = attentionMask[i] != 0L
            }
            mask[0] = true
            return mask
        }

        fun fromJsonFile(
            file: File,
            padLength: Int = DEFAULT_PAD_LENGTH,
            keepLength: Int = DEFAULT_KEEP_LENGTH
        ): SiglipTokenizer {
            if (!file.isFile) {
                throw NyxMissingArtifactException(
                    "SigLIP tokenizer.json not found at ${file.absolutePath}",
                    missingArtifact = file.name
                )
            }
            return fromJsonString(file.readText(StandardCharsets.UTF_8), padLength, keepLength)
        }

        fun fromJsonString(
            jsonText: String,
            padLength: Int = DEFAULT_PAD_LENGTH,
            keepLength: Int = DEFAULT_KEEP_LENGTH
        ): SiglipTokenizer {
            val root = Json { ignoreUnknownKeys = true }.parseToJsonElement(jsonText).jsonObject
            val model = root["model"]?.jsonObject
                ?: throw IllegalArgumentException("Invalid SigLIP tokenizer.json: missing 'model' object")
            val vocabArr = model["vocab"]?.jsonArray
                ?: throw IllegalArgumentException("Invalid SigLIP tokenizer.json: missing 'model.vocab'")

            val pieces = ArrayList<String>(vocabArr.size)
            val scores = DoubleArray(vocabArr.size)
            for (idx in 0 until vocabArr.size) {
                val entry = vocabArr[idx].jsonArray
                pieces.add(entry[0].jsonPrimitive.content)
                scores[idx] = entry[1].jsonPrimitive.double
            }

            var eosId = DEFAULT_EOS_ID
            var unkId = model["unk_id"]?.jsonPrimitive?.intOrNull ?: DEFAULT_UNK_ID
            (root["added_tokens"] as? JsonArray)?.forEach { elem ->
                val obj = elem.jsonObject
                val content = obj["content"]?.jsonPrimitive?.content ?: return@forEach
                val id = obj["id"]?.jsonPrimitive?.intOrNull ?: return@forEach
                when (content) {
                    "</s>" -> eosId = id
                    "<unk>" -> unkId = id
                }
            }

            val byteFallback = model["byte_fallback"]?.jsonPrimitive?.booleanOrNull ?: true
            return SiglipTokenizer(
                pieces = pieces,
                scores = scores,
                padLength = padLength,
                keepLength = keepLength,
                padTokenId = eosId,
                eosTokenId = eosId,
                unkTokenId = unkId,
                byteFallback = byteFallback
            )
        }
    }

    private fun normalize(text: String): String {
        val lower = Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase(Locale.US)
        val noPunct = PUNCT_REGEX.replace(lower, "")
        val singleWs = WHITESPACE_REGEX.replace(noPunct, " ").trim()
        return MULTI_SPACE_REGEX.replace(singleWs, " ")
    }

    fun tokenizeToIds(text: String): IntArray {
        val normalized = normalize(text)
        if (normalized.isEmpty()) return IntArray(0)

        val surface = METASPACE + normalized.replace(' ', METASPACE)
        val n = surface.length
        val dp = DoubleArray(n + 1) { Double.NEGATIVE_INFINITY }
        val prevPos = IntArray(n + 1) { -1 }
        val prevTok = IntArray(n + 1) { -1 }
        dp[0] = 0.0

        val unkPenalty = -20.0
        for (i in 0 until n) {
            if (dp[i] == Double.NEGATIVE_INFINITY) continue

            var node: TrieNode? = trieRoot
            var matched = false
            for (j in i until n) {
                node = node?.children?.get(surface[j]) ?: break
                val id = node.tokenId
                if (id >= 0) {
                    matched = true
                    val candidate = dp[i] + scores[id]
                    if (candidate > dp[j + 1]) {
                        dp[j + 1] = candidate
                        prevPos[j + 1] = i
                        prevTok[j + 1] = id
                    }
                }
            }

            // Fallback when no single-character piece exists in vocab at position i
            if (!matched || dp[i + 1] == Double.NEGATIVE_INFINITY) {
                val candidate = dp[i] + unkPenalty
                if (candidate > dp[i + 1]) {
                    dp[i + 1] = candidate
                    prevPos[i + 1] = i
                    prevTok[i + 1] = -2 // sentinel for byte fallback / unk
                }
            }
        }

        val reversed = ArrayList<Int>(n)
        var cur = n
        while (cur > 0) {
            val start = prevPos[cur].takeIf { it >= 0 } ?: (cur - 1)
            val tok = prevTok[cur]
            if (tok >= 0) {
                reversed.add(tok)
            } else if (byteFallback) {
                val bytes = surface.substring(start, cur).toByteArray(StandardCharsets.UTF_8)
                for (bIdx in bytes.indices.reversed()) {
                    reversed.add(byteTokenIds[bytes[bIdx].toInt() and 0xFF])
                }
            } else {
                reversed.add(unkTokenId)
            }
            cur = start
        }
        reversed.reverse()
        return reversed.toIntArray()
    }

    fun encodeRaw(text: String): TokenizedText {
        val contentIds = tokenizeToIds(text)
        val maxContent = (padLength - 1).coerceAtLeast(0)
        val usedContent = minOf(contentIds.size, maxContent)

        val inputIds = LongArray(padLength) { padTokenId.toLong() }
        val attentionMask = LongArray(padLength) { 0L }

        for (i in 0 until usedContent) {
            inputIds[i] = contentIds[i].toLong()
            attentionMask[i] = 1L
        }
        inputIds[usedContent] = eosTokenId.toLong()
        attentionMask[usedContent] = 1L

        return TokenizedText(inputIds = inputIds, attentionMask = attentionMask)
    }

    fun encodeWrapped(prompt: String): TokenizedText = encodeRaw(wrapPrompt(prompt))

    override fun encode(text: String): TokenizedText = encodeWrapped(text)

    fun textMaskFor(tokenized: TokenizedText): BooleanArray = buildTextMask(tokenized.attentionMask, keepLength)
}
