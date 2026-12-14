package ua.com.kolo3d.admin;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Віджет: продажі за сьогодні і замовлення в обробці. Оновлюється раз на 30 хв і при відкритті застосунку. */
public class KoloWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
        final PendingResult pending = goAsync();
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                fetch(app);
                render(app, manager, ids);
            } catch (Exception ignored) {
            } finally {
                pending.finish();
            }
        }).start();
    }

    private static String get(SharedPreferences p, String path) throws Exception {
        String base = p.getString("base", "");
        String q = p.getString("q", "");
        String url = base + "/wp-json/wc/v3" + path;
        if (!q.isEmpty()) url += (url.contains("?") ? "&" : "?") + q;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setRequestProperty("Accept", "application/json");
        String auth = p.getString("auth", "");
        if (!auth.isEmpty()) c.setRequestProperty("Authorization", auth);
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            return sb.toString();
        } finally {
            c.disconnect();
        }
    }

    static void fetch(Context ctx) throws Exception {
        SharedPreferences p = KoloWidgetPlugin.prefs(ctx);
        if (p.getString("base", "").isEmpty()) return;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        JSONArray sales = new JSONArray(get(p, "/reports/sales?date_min=" + today + "&date_max=" + today));
        JSONObject s = sales.getJSONObject(0);
        int processing = 0;
        JSONArray totals = new JSONArray(get(p, "/reports/orders/totals"));
        for (int i = 0; i < totals.length(); i++) {
            JSONObject t = totals.getJSONObject(i);
            if ("processing".equals(t.optString("slug"))) processing = t.optInt("total");
        }
        NumberFormat nf = NumberFormat.getIntegerInstance(new Locale("uk", "UA"));
        p.edit()
                .putString("sales", nf.format(Math.round(s.optDouble("total_sales", 0))) + " ₴")
                .putInt("orders", s.optInt("total_orders", 0))
                .putInt("processing", processing)
                .putLong("at", System.currentTimeMillis())
                .apply();
    }

    static void render(Context ctx, AppWidgetManager manager, int[] ids) {
        SharedPreferences p = KoloWidgetPlugin.prefs(ctx);
        boolean money = p.getBoolean("money", true);
        long at = p.getLong("at", 0);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.kolo_widget);
        v.setTextViewText(R.id.kw_sales, money ? p.getString("sales", "—") : String.valueOf(p.getInt("orders", 0)));
        v.setTextViewText(R.id.kw_sub, money
                ? p.getInt("orders", 0) + " замовл. сьогодні"
                : "замовлень сьогодні");
        v.setTextViewText(R.id.kw_proc, "В обробці: " + p.getInt("processing", 0));
        v.setTextViewText(R.id.kw_time, at == 0 ? "відкрийте застосунок"
                : "оновлено " + new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at)));
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.kw_root, pi);
        for (int id : ids) manager.updateAppWidget(id, v);
    }
}
