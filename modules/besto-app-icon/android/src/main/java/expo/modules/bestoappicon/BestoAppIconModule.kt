package expo.modules.bestoappicon

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The launcher icon. Each icon is an <activity-alias> of MainActivity named ".MainActivity<Name>"
 * (plugins/with-app-icon-choices.js) and exactly one is enabled.
 *
 * A pick is saved and only applied once the app is in the background: switching the enabled alias while the
 * activity it launched is in front can close the app on some phones, and the launcher redraws either way.
 */
class BestoAppIconModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val prefs
    get() = context.getSharedPreferences("besto-app-icon", Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("BestoAppIcon")

    Function("getIcon") {
      prefs.getString(PENDING, null) ?: enabledIcon()
    }

    Function("setIcon") { name: String ->
      if (aliasesByIcon()[name] == null) throw IllegalArgumentException("No app icon called $name")
      if (name == enabledIcon()) prefs.edit().remove(PENDING).apply()
      else prefs.edit().putString(PENDING, name).apply()
      name
    }

    OnActivityEntersBackground { applyPending() }
  }

  private fun applyPending() {
    val ctx = appContext.reactContext?.applicationContext ?: return
    val pending = prefs.getString(PENDING, null) ?: return
    val aliases = aliasesByIcon()
    val target = aliases[pending]
    if (target == null) {
      prefs.edit().remove(PENDING).apply()
      return
    }
    val pm = ctx.packageManager
    // Enable the new one first, so there is never a moment with no launcher entry at all.
    pm.setComponentEnabledSetting(ComponentName(ctx, target), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
    for ((name, alias) in aliases) {
      if (name != pending) pm.setComponentEnabledSetting(ComponentName(ctx, alias), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
    }
    prefs.edit().remove(PENDING).apply()
  }

  private fun enabledIcon(): String {
    val pm = context.packageManager
    for ((name, alias) in aliasesByIcon()) {
      val state = pm.getComponentEnabledSetting(ComponentName(context, alias))
      if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return name
    }
    // Nothing switched yet: the manifest's own default is in force.
    return DEFAULT
  }

  /** Icon name ("default", "logo_white") to the alias class, read from the installed app's own activities. */
  private fun aliasesByIcon(): Map<String, String> {
    val pm = context.packageManager
    val flags = PackageManager.GET_ACTIVITIES or PackageManager.MATCH_DISABLED_COMPONENTS
    @Suppress("DEPRECATION")
    val activities = pm.getPackageInfo(context.packageName, flags).activities ?: return emptyMap()
    return activities
      .filter { it.targetActivity != null && it.name.substringAfterLast('.').startsWith(ALIAS_PREFIX) }
      .associate { it.name.substringAfterLast('.').removePrefix(ALIAS_PREFIX).replaceFirstChar(Char::lowercase) to it.name }
      .filterKeys { it.isNotEmpty() }
  }

  companion object {
    private const val PENDING = "pending"
    private const val DEFAULT = "default"
    private const val ALIAS_PREFIX = "MainActivity"
  }
}
