<?php
/**
 * Plugin Name: Kolo Push
 * Description: Миттєві push-сповіщення в застосунок Kolo Admin про нові та оплачені замовлення (Firebase Cloud Messaging).
 * Version: 1.0.0
 * Author: 3Dkolo
 * Requires Plugins: woocommerce
 * Text Domain: kolo-push
 */

if (!defined('ABSPATH')) exit;

final class Kolo_Push {
    const OPT_SA = 'kolo_push_service_account';
    const OPT_DEVICES = 'kolo_push_devices';
    const TOKEN_CACHE = 'kolo_push_access_token';

    public static function init() {
        add_action('rest_api_init', [__CLASS__, 'routes']);
        add_action('admin_menu', [__CLASS__, 'menu'], 99);
        add_action('woocommerce_new_order', [__CLASS__, 'on_new_order'], 20, 1);
        add_action('woocommerce_order_status_changed', [__CLASS__, 'on_status_changed'], 20, 3);
        add_action('kolo_push_send', [__CLASS__, 'send_for_order'], 10, 2);
    }

    /* ---------- REST: реєстрація пристроїв (авторизація ключами WooCommerce) ---------- */
    public static function routes() {
        $perm = function () { return current_user_can('manage_woocommerce'); };
        register_rest_route('wc/v3', '/kolo-push/register', [
            ['methods' => 'POST', 'callback' => [__CLASS__, 'rest_register'], 'permission_callback' => $perm],
            ['methods' => 'DELETE', 'callback' => [__CLASS__, 'rest_unregister'], 'permission_callback' => $perm],
        ]);
        register_rest_route('wc/v3', '/kolo-push/test', [
            'methods' => 'POST', 'callback' => [__CLASS__, 'rest_test'], 'permission_callback' => $perm,
        ]);
        register_rest_route('wc/v3', '/kolo-push/status', [
            'methods' => 'GET', 'callback' => [__CLASS__, 'rest_status'], 'permission_callback' => $perm,
        ]);
    }

    private static function devices() {
        $d = get_option(self::OPT_DEVICES, []);
        return is_array($d) ? $d : [];
    }
    private static function save_devices($d) { update_option(self::OPT_DEVICES, $d, false); }

    public static function rest_register(WP_REST_Request $r) {
        $token = sanitize_text_field((string) $r->get_param('token'));
        if (strlen($token) < 20) return new WP_Error('kolo_push_token', 'Invalid token', ['status' => 400]);
        $events = (array) $r->get_param('events');
        $d = self::devices();
        $d[$token] = [
            'name'  => sanitize_text_field((string) $r->get_param('name')) ?: 'Kolo Admin',
            'role'  => sanitize_key((string) $r->get_param('role')),
            'new'   => !isset($events['new']) || (bool) $events['new'],
            'paid'  => !isset($events['paid']) || (bool) $events['paid'],
            'money' => (bool) $r->get_param('money'),
            'seen'  => time(),
        ];
        self::save_devices($d);
        return ['ok' => true, 'configured' => self::configured(), 'devices' => count($d)];
    }

    public static function rest_unregister(WP_REST_Request $r) {
        $d = self::devices();
        unset($d[(string) $r->get_param('token')]);
        self::save_devices($d);
        return ['ok' => true];
    }

    public static function rest_test(WP_REST_Request $r) {
        $token = (string) $r->get_param('token');
        $res = self::send($token, '✅ Kolo Push працює', 'Миттєві сповіщення про замовлення підключено', ['type' => 'test']);
        return is_wp_error($res) ? $res : ['ok' => true];
    }

    public static function rest_status() {
        return ['configured' => self::configured(), 'devices' => count(self::devices()), 'version' => '1.0.0'];
    }

    /* ---------- події WooCommerce ---------- */
    public static function on_new_order($order_id) {
        self::queue((int) $order_id, 'new');
    }

    public static function on_status_changed($order_id, $from, $to) {
        if ($to === 'processing' && in_array($from, ['pending', 'on-hold', 'failed'], true)) {
            self::queue((int) $order_id, 'paid');
        }
    }

    private static function queue($order_id, $type) {
        static $queued = [];
        $key = $order_id . ':' . $type;
        if (isset($queued[$key])) return;
        $queued[$key] = true;
        // Відправляємо у фоні, щоб не гальмувати оформлення замовлення
        if (function_exists('as_enqueue_async_action')) {
            as_enqueue_async_action('kolo_push_send', [$order_id, $type], 'kolo-push');
        } else {
            add_action('shutdown', function () use ($order_id, $type) { self::send_for_order($order_id, $type); });
        }
    }

    public static function send_for_order($order_id, $type) {
        $order = wc_get_order($order_id);
        if (!$order || $order->get_status() === 'checkout-draft') return;
        $name = trim($order->get_billing_first_name() . ' ' . $order->get_billing_last_name());
        $total = html_entity_decode(wp_strip_all_tags(wc_price($order->get_total(), ['currency' => $order->get_currency()])), ENT_QUOTES, 'UTF-8');
        $qty = 0;
        foreach ($order->get_items() as $item) $qty += (int) $item->get_quantity();
        $title = $type === 'paid' ? 'Оплачено замовлення #' . $order->get_order_number() : 'Нове замовлення #' . $order->get_order_number();
        foreach (self::devices() as $token => $dev) {
            if (empty($dev[$type])) continue;
            $body = trim(($name ? $name . ' · ' : '') . $qty . ' шт' . (!empty($dev['money']) ? ' · ' . $total : '') . ' · ' . $order->get_payment_method_title(), ' ·');
            self::send($token, $title, $body, ['order_id' => (string) $order_id, 'type' => $type]);
        }
    }

    /* ---------- Firebase Cloud Messaging HTTP v1 ---------- */
    private static function sa() {
        $sa = json_decode((string) get_option(self::OPT_SA, ''), true);
        return (is_array($sa) && !empty($sa['private_key']) && !empty($sa['client_email']) && !empty($sa['project_id'])) ? $sa : null;
    }
    public static function configured() { return (bool) self::sa(); }

    private static function b64url($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }

    private static function access_token() {
        $cached = get_transient(self::TOKEN_CACHE);
        if ($cached) return $cached;
        $sa = self::sa();
        if (!$sa) return new WP_Error('kolo_push_sa', 'Не вказано ключ сервісного акаунта Firebase');
        $now = time();
        $head = self::b64url(wp_json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
        $claim = self::b64url(wp_json_encode([
            'iss' => $sa['client_email'],
            'scope' => 'https://www.googleapis.com/auth/firebase.messaging',
            'aud' => $sa['token_uri'] ?? 'https://oauth2.googleapis.com/token',
            'iat' => $now, 'exp' => $now + 3600,
        ]));
        $sig = '';
        if (!openssl_sign($head . '.' . $claim, $sig, $sa['private_key'], 'sha256WithRSAEncryption')) {
            return new WP_Error('kolo_push_sign', 'Не вдалося підписати запит (перевірте ключ)');
        }
        $res = wp_remote_post($sa['token_uri'] ?? 'https://oauth2.googleapis.com/token', [
            'timeout' => 10,
            'body' => ['grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $head . '.' . $claim . '.' . self::b64url($sig)],
        ]);
        if (is_wp_error($res)) return $res;
        $data = json_decode(wp_remote_retrieve_body($res), true);
        if (empty($data['access_token'])) return new WP_Error('kolo_push_oauth', 'Google: ' . wp_remote_retrieve_body($res));
        set_transient(self::TOKEN_CACHE, $data['access_token'], 50 * MINUTE_IN_SECONDS);
        return $data['access_token'];
    }

    public static function send($token, $title, $body, $data = []) {
        $sa = self::sa();
        if (!$sa) return new WP_Error('kolo_push_sa', 'Плагін Kolo Push не налаштовано: вставте ключ Firebase у WooCommerce → Kolo Push');
        $at = self::access_token();
        if (is_wp_error($at)) return $at;
        $res = wp_remote_post('https://fcm.googleapis.com/v1/projects/' . rawurlencode($sa['project_id']) . '/messages:send', [
            'timeout' => 10,
            'headers' => ['Authorization' => 'Bearer ' . $at, 'Content-Type' => 'application/json'],
            'body' => wp_json_encode(['message' => [
                'token' => $token,
                'notification' => ['title' => $title, 'body' => $body],
                'data' => array_map('strval', $data),
                'android' => ['priority' => 'HIGH', 'notification' => ['channel_id' => 'orders', 'sound' => 'default', 'icon' => 'ic_stat_kolo', 'color' => '#E8572A']],
            ]]),
        ]);
        if (is_wp_error($res)) return $res;
        $code = wp_remote_retrieve_response_code($res);
        if ($code === 404 || ($code === 400 && strpos(wp_remote_retrieve_body($res), 'registration token') !== false)) {
            $d = self::devices(); unset($d[$token]); self::save_devices($d); // застосунок видалено
        }
        if ($code === 401) delete_transient(self::TOKEN_CACHE);
        return $code === 200 ? true : new WP_Error('kolo_push_fcm', 'FCM ' . $code . ': ' . wp_remote_retrieve_body($res));
    }

    /* ---------- сторінка налаштувань ---------- */
    public static function menu() {
        add_submenu_page('woocommerce', 'Kolo Push', 'Kolo Push', 'manage_woocommerce', 'kolo-push', [__CLASS__, 'page']);
    }

    public static function page() {
        if (!current_user_can('manage_woocommerce')) return;
        $msg = '';
        $sa_saved = self::configured();
        if (isset($_POST['kolo_push_nonce']) && wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['kolo_push_nonce'])), 'kolo_push_save')) {
            if (isset($_POST['kolo_push_sa'])) {
                $raw = trim(wp_unslash($_POST['kolo_push_sa']));
                $json = json_decode($raw, true);
                if ($raw === '') { $msg = $sa_saved ? 'Ключ не змінено.' : 'Вставте вміст JSON-файлу.'; }
                elseif (!is_array($json) || empty($json['private_key']) || empty($json['client_email'])) { $msg = '❌ Це не схоже на ключ сервісного акаунта Firebase (JSON).'; }
                else { update_option(self::OPT_SA, $raw, false); delete_transient(self::TOKEN_CACHE); $msg = '✅ Ключ збережено. Проєкт: ' . esc_html($json['project_id']); }
            }
            if (!empty($_POST['kolo_push_remove'])) {
                $d = self::devices(); unset($d[sanitize_text_field(wp_unslash($_POST['kolo_push_remove']))]); self::save_devices($d); $msg = 'Пристрій видалено.';
            }
            if (!empty($_POST['kolo_push_test'])) {
                $ok = 0; $err = '';
                foreach (array_keys(self::devices()) as $t) { $r = self::send($t, '✅ Kolo Push працює', 'Тестове сповіщення з сайту', ['type' => 'test']); if ($r === true) $ok++; else $err = $r->get_error_message(); }
                $msg = $ok ? "✅ Надіслано на пристроїв: $ok" : '❌ ' . esc_html($err ?: 'Немає зареєстрованих пристроїв');
            }
        }
        $sa = self::sa();
        ?>
        <div class="wrap">
            <h1>Kolo Push</h1>
            <?php if ($msg) echo '<div class="notice notice-info"><p>' . wp_kses_post($msg) . '</p></div>'; ?>
            <p>Миттєві сповіщення про нові й оплачені замовлення в застосунок <b>Kolo Admin</b>.</p>
            <h2>1. Ключ Firebase</h2>
            <p>Firebase Console → ⚙ Project settings → <b>Service accounts</b> → <b>Generate new private key</b>. Відкрийте завантажений файл .json і вставте весь його вміст сюди.</p>
            <form method="post">
                <?php wp_nonce_field('kolo_push_save', 'kolo_push_nonce'); ?>
                <textarea name="kolo_push_sa" rows="8" style="width:100%;max-width:800px;font-family:monospace" placeholder="<?php echo esc_attr($sa ? '✓ Ключ збережено (проєкт ' . $sa['project_id'] . '). Щоб замінити — вставте новий JSON.' : '{&quot;type&quot;: &quot;service_account&quot;, ...}'); ?>"></textarea>
                <p><button class="button button-primary">Зберегти ключ</button></p>
            </form>
            <h2>2. Пристрої</h2>
            <p>Телефони реєструються самі, коли відкриваєте Kolo Admin з увімкненими сповіщеннями.</p>
            <table class="widefat striped" style="max-width:800px">
                <thead><tr><th>Співробітник</th><th>Режим</th><th>Нові</th><th>Оплата</th><th>Востаннє</th><th></th></tr></thead>
                <tbody>
                <?php foreach (self::devices() as $t => $d): ?>
                    <tr><td><?php echo esc_html($d['name']); ?></td><td><?php echo esc_html($d['role']); ?></td>
                        <td><?php echo !empty($d['new']) ? '✓' : '—'; ?></td><td><?php echo !empty($d['paid']) ? '✓' : '—'; ?></td>
                        <td><?php echo esc_html(wp_date('d.m.Y H:i', (int) $d['seen'])); ?></td>
                        <td><form method="post" style="margin:0"><?php wp_nonce_field('kolo_push_save', 'kolo_push_nonce'); ?><input type="hidden" name="kolo_push_remove" value="<?php echo esc_attr($t); ?>"><button class="button-link-delete">Видалити</button></form></td></tr>
                <?php endforeach; if (!self::devices()) echo '<tr><td colspan="6">Поки немає</td></tr>'; ?>
                </tbody>
            </table>
            <form method="post" style="margin-top:12px"><?php wp_nonce_field('kolo_push_save', 'kolo_push_nonce'); ?><input type="hidden" name="kolo_push_test" value="1"><button class="button">Надіслати тестове сповіщення</button></form>
        </div>
        <?php
    }
}

add_action('plugins_loaded', function () {
    if (class_exists('WooCommerce')) Kolo_Push::init();
});
