package expo.modules.bestohaptics

import android.os.Build
import android.view.HapticFeedbackConstants
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The phone's own touch feedback, through View.performHapticFeedback: no vibrate permission, the system's tuned
 * feel for each kind, and it stays silent when "Touch feedback" is off in the phone's settings.
 */
class BestoHapticsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BestoHaptics")

    Function("perform") { kind: String ->
      val activity = appContext.currentActivity ?: return@Function false
      val constant = feedbackFor(kind) ?: return@Function false
      activity.runOnUiThread { activity.window?.decorView?.performHapticFeedback(constant) }
      true
    }
  }

  private fun feedbackFor(kind: String): Int? = when (kind) {
    // A control answered a press.
    "tap" -> HapticFeedbackConstants.VIRTUAL_KEY
    // A tab or picker row: one notch.
    "step" -> if (Build.VERSION.SDK_INT >= 34) HapticFeedbackConstants.SEGMENT_TICK else HapticFeedbackConstants.CLOCK_TICK
    // A slider passing a value while dragged: the lightest there is.
    "tick" -> if (Build.VERSION.SDK_INT >= 34) HapticFeedbackConstants.SEGMENT_FREQUENT_TICK else HapticFeedbackConstants.CLOCK_TICK
    "confirm" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
    "reject" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
    else -> null
  }
}
