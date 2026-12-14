package ua.com.kolo3d.admin;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Передає віджету адресу магазину й ключі, а також свіжі цифри з застосунку. */
@CapacitorPlugin(name = "KoloWidget")
public class KoloWidgetPlugin extends Plugin {

    @PluginMethod
    public void setConfig(PluginCall call) {
        SharedPreferences.Editor e = prefs(getContext()).edit();
        e.putString("base", call.getString("base", ""));
        e.putString("auth", call.getString("auth", ""));
        e.putString("q", call.getString("q", ""));
        e.putBoolean("money", call.getBoolean("money", true));
        e.apply();
        refresh(getContext(), true);
        call.resolve();
    }

    @PluginMethod
    public void setData(PluginCall call) {
        SharedPreferences.Editor e = prefs(getContext()).edit();
        e.putString("sales", call.getString("sales", ""));
        e.putInt("orders", call.getInt("orders", 0));
        e.putInt("processing", call.getInt("processing", 0));
        e.putLong("at", System.currentTimeMillis());
        e.apply();
        refresh(getContext(), false);
        call.resolve();
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("kolo_widget", Context.MODE_PRIVATE);
    }

    static void refresh(Context c, boolean fetch) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, KoloWidgetProvider.class));
        if (ids.length == 0) return;
        if (fetch) {
            Intent i = new Intent(c, KoloWidgetProvider.class);
            i.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            c.sendBroadcast(i);
        } else {
            KoloWidgetProvider.render(c, m, ids);
        }
    }
}
