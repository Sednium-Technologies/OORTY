package oorty.sednium.app.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

data class UiElementNode(
    val text: String?,
    val contentDescription: String?,
    val resourceId: String?,
    val className: String?,
    val bounds: List<Int>,
    val isClickable: Boolean,
    val isEditable: Boolean,
    val isScrollable: Boolean
)

/**
 * Autonomous device control Accessibility Service for Oorty.
 * Powers screen perception, visual gestures, coordinate taps, typing,
 * and global navigation for all on-device and cloud LLM engines.
 */
class OortyAccessibilityService : AccessibilityService() {

    companion object {
        private const val TAG = "OortyAccessibility"

        @Volatile
        var instance: OortyAccessibilityService? = null
            private set

        val isServiceRunning: Boolean
            get() = instance != null
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        Log.i(TAG, "Oorty Accessibility Service connected and active.")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Events monitored for UI state reactivity
    }

    override fun onInterrupt() {
        Log.w(TAG, "Oorty Accessibility Service interrupted.")
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance == this) {
            instance = null
        }
        Log.i(TAG, "Oorty Accessibility Service destroyed.")
    }

    /**
     * Dispatches a tap gesture at the specified screen coordinates.
     */
    fun dispatchClick(x: Float, y: Float, durationMs: Long = 80L): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, durationMs.coerceAtLeast(1L))
        val gesture = GestureDescription.Builder().addStroke(stroke).build()

        var result = false
        val latch = CountDownLatch(1)
        val dispatched = dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription?) {
                result = true
                latch.countDown()
            }

            override fun onCancelled(gestureDescription: GestureDescription?) {
                result = false
                latch.countDown()
            }
        }, null)

        if (dispatched) {
            latch.await(durationMs + 300L, TimeUnit.MILLISECONDS)
        }
        return result
    }

    /**
     * Dispatches a linear swipe gesture between two coordinate points.
     */
    fun dispatchSwipe(
        startX: Float,
        startY: Float,
        endX: Float,
        endY: Float,
        durationMs: Long = 300L
    ): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val path = Path().apply {
            moveTo(startX, startY)
            lineTo(endX, endY)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0, durationMs.coerceAtLeast(1L))
        val gesture = GestureDescription.Builder().addStroke(stroke).build()

        var result = false
        val latch = CountDownLatch(1)
        val dispatched = dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription?) {
                result = true
                latch.countDown()
            }

            override fun onCancelled(gestureDescription: GestureDescription?) {
                result = false
                latch.countDown()
            }
        }, null)

        if (dispatched) {
            latch.await(durationMs + 300L, TimeUnit.MILLISECONDS)
        }
        return result
    }

    /**
     * Dispatches a scroll action in the specified direction.
     * Tries active scrollable accessibility node first, falling back to swipe gesture.
     */
    fun dispatchScroll(direction: String): Boolean {
        val root = rootInActiveWindow
        val scrollableNode = findScrollableNode(root)
        if (scrollableNode != null) {
            val action = when (direction.lowercase()) {
                "down", "right" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
                "up", "left" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                else -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            }
            val performed = scrollableNode.performAction(action)
            scrollableNode.recycle()
            if (performed) return true
        }

        // Gesture swipe fallback using display metrics
        val metrics = resources.displayMetrics
        val width = metrics.widthPixels.toFloat()
        val height = metrics.heightPixels.toFloat()
        val centerX = width / 2f
        val centerY = height / 2f

        return when (direction.lowercase()) {
            "down" -> dispatchSwipe(centerX, centerY + (height * 0.25f), centerX, centerY - (height * 0.25f), 300)
            "up" -> dispatchSwipe(centerX, centerY - (height * 0.25f), centerX, centerY + (height * 0.25f), 300)
            "left" -> dispatchSwipe(centerX + (width * 0.3f), centerY, centerX - (width * 0.3f), centerY, 300)
            "right" -> dispatchSwipe(centerX - (width * 0.3f), centerY, centerX + (width * 0.3f), centerY, 300)
            else -> dispatchSwipe(centerX, centerY + (height * 0.25f), centerX, centerY - (height * 0.25f), 300)
        }
    }

    /**
     * Inputs text into the currently focused editable field.
     */
    fun inputText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            ?: findEditableNode(root)

        return if (focused != null && focused.isEditable) {
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            }
            val ok = focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            focused.recycle()
            ok
        } else {
            false
        }
    }

    /**
     * Executes global system navigation gestures.
     */
    fun performGlobal(action: String): Boolean {
        val globalAction = when (action.lowercase()) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            "screenshot" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT else -1
            else -> -1
        }
        return if (globalAction != -1) performGlobalAction(globalAction) else false
    }

    /**
     * Inspects the active screen window and extracts interactive UI nodes with coordinates.
     */
    fun inspectScreen(): List<UiElementNode> {
        val root = rootInActiveWindow ?: return emptyList()
        val elements = mutableListOf<UiElementNode>()

        fun traverse(node: AccessibilityNodeInfo?) {
            if (node == null) return
            val rect = Rect()
            node.getBoundsInScreen(rect)

            val text = node.text?.toString()
            val desc = node.contentDescription?.toString()
            val resId = node.viewIdResourceName
            val cls = node.className?.toString()
            val isClickable = node.isClickable
            val isEditable = node.isEditable
            val isScrollable = node.isScrollable

            if (!text.isNullOrBlank() || !desc.isNullOrBlank() || isClickable || isEditable || isScrollable) {
                elements.add(
                    UiElementNode(
                        text = text,
                        contentDescription = desc,
                        resourceId = resId,
                        className = cls,
                        bounds = listOf(rect.left, rect.top, rect.right, rect.bottom),
                        isClickable = isClickable,
                        isEditable = isEditable,
                        isScrollable = isScrollable
                    )
                )
            }

            for (i in 0 until node.childCount) {
                traverse(node.getChild(i))
            }
        }

        traverse(root)
        return elements
    }

    /**
     * Taps an element matching the given text query or resource ID.
     */
    fun tapElement(targetTextOrId: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val query = targetTextOrId.trim()

        // 1. Search by text content
        val nodesByText = root.findAccessibilityNodeInfosByText(query)
        if (!nodesByText.isNullOrEmpty()) {
            val node = nodesByText.first()
            if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true
            }
            val rect = Rect()
            node.getBoundsInScreen(rect)
            return dispatchClick(rect.centerX().toFloat(), rect.centerY().toFloat())
        }

        // 2. Search by view ID
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2) {
            val nodesById = root.findAccessibilityNodeInfosByViewId(query)
            if (!nodesById.isNullOrEmpty()) {
                val node = nodesById.first()
                if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
                val rect = Rect()
                node.getBoundsInScreen(rect)
                return dispatchClick(rect.centerX().toFloat(), rect.centerY().toFloat())
            }
        }

        // 3. Recursive fuzzy text/contentDescription search
        var clicked = false
        fun searchFuzzy(node: AccessibilityNodeInfo?) {
            if (node == null || clicked) return
            val text = node.text?.toString().orEmpty()
            val desc = node.contentDescription?.toString().orEmpty()
            val resId = node.viewIdResourceName.orEmpty()

            if (text.contains(query, ignoreCase = true) ||
                desc.contains(query, ignoreCase = true) ||
                resId.contains(query, ignoreCase = true)
            ) {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                clicked = node.performAction(AccessibilityNodeInfo.ACTION_CLICK) ||
                    dispatchClick(rect.centerX().toFloat(), rect.centerY().toFloat())
                return
            }

            for (i in 0 until node.childCount) {
                searchFuzzy(node.getChild(i))
            }
        }

        searchFuzzy(root)
        return clicked
    }

    private fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val found = findScrollableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    private fun findEditableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isEditable) return node
        for (i in 0 until node.childCount) {
            val found = findEditableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }
}
