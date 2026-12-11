package org.geomaker.solo;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Envio diário (12 h) das análises para a pesquisa, só com consentimento.
 * Com endpoint configurado (web/coleta.json → Google Apps Script), envia sozinho assim que houver
 * internet; sem endpoint, avisa com uma notificação que prepara o e-mail com as análises anexadas.
 */
final class Coleta {

    static final String ACAO_ALARME = "org.geomaker.solo.COLETA_ALARME";
    static final String ACAO_EMAIL = "org.geomaker.solo.ENVIAR_EMAIL";
    private static final String PREFS = "coleta";
    private static final String CANAL = "coleta";
    private static final int ID_TRABALHO = 1201;
    private static final int LOTE = 100;

    private Coleta() {
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONObject config(Context c) {
        try (InputStream in = c.getAssets().open("coleta.json")) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            return new JSONObject(b.toString("UTF-8"));
        } catch (IOException | JSONException e) {
            return new JSONObject();
        }
    }

    static int hora(Context c) {
        int h = config(c).optInt("hora_envio", 12);
        return h < 0 || h > 23 ? 12 : h;
    }

    static String consentimento(Context c) {
        return prefs(c).getString("nivel", "");
    }

    static boolean autorizado(Context c) {
        String n = consentimento(c);
        return "completo".equals(n) || "resultados".equals(n);
    }

    static void definirConsentimento(Context c, String nivel) {
        if (!"completo".equals(nivel) && !"resultados".equals(nivel) && !"nao".equals(nivel)) nivel = "";
        prefs(c).edit().putString("nivel", nivel).putLong("nivel_em", System.currentTimeMillis()).apply();
        agendar(c);
    }

    static String versao(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    static String agoraISO() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }

    // --------------------------------------------------------------- agenda --
    /** Próximo horário de envio (12 h local) a partir de agora. */
    static long proximoHorario(long agora, int hora) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(agora);
        c.set(Calendar.HOUR_OF_DAY, hora);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        if (c.getTimeInMillis() <= agora) c.add(Calendar.DAY_OF_MONTH, 1);
        return c.getTimeInMillis();
    }

    /** Já passou das 12 h e não houve envio desde o último marco (aparelho desligado, sem rede…)? */
    static boolean devoEnviar(Context c) {
        long agora = System.currentTimeMillis(), ultimo = prefs(c).getLong("ultimo_envio", 0);
        long marco = proximoHorario(agora, hora(c)) - 24L * 3600 * 1000;
        return ultimo < marco;
    }

    /**
     * Despertador diário (janela de 20 min a partir das 12 h; não exige permissão de alarme exato).
     * O envio para a pesquisa é acessório: uma recusa do sistema ao agendar nunca derruba o app.
     */
    static void agendar(Context c) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, ReceptorColeta.class).setAction(ACAO_ALARME),
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            am.setWindow(AlarmManager.RTC_WAKEUP, proximoHorario(System.currentTimeMillis(), hora(c)), 20 * 60 * 1000L, pi);
        } catch (RuntimeException e) {
            // sem despertador: o envio fica para a próxima abertura do app
        }
    }

    /**
     * Pede ao sistema para rodar o envio assim que houver internet. Devolve false se o sistema recusar.
     * Android 14+ (API 34): trabalho que exige rede pede a permissão ACCESS_NETWORK_STATE no manifesto;
     * sem ela, JobScheduler.schedule lança SecurityException (era o que fechava o app ao abrir).
     */
    static boolean agendarTrabalho(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return false;
            return js.schedule(new JobInfo.Builder(ID_TRABALHO, new ComponentName(c, ServicoColeta.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setBackoffCriteria(30 * 60 * 1000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                    .setPersisted(true)
                    .build()) == JobScheduler.RESULT_SUCCESS;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Na abertura do app: despertador do dia e, com o envio autorizado, o envio que ficou atrasado. */
    static void iniciar(Context c) {
        try {
            agendar(c);
            if (autorizado(c) && devoEnviar(c)) agendarTrabalho(c);
        } catch (RuntimeException e) {
            // o app abre mesmo que o envio para a pesquisa não possa ser agendado
        }
    }

    // ---------------------------------------------------------------- envio --
    /** Mesmo formato de GeoColeta.paraEnvio (web/coleta.js). */
    static String montarEnvio(List<String[]> linhas, String nivel, String app) throws JSONException {
        JSONArray regs = new JSONArray();
        for (String[] l : linhas) {
            JSONObject o = new JSONObject(l[1]);
            o.remove("enviado");
            o.remove("enviado_em");
            if (!"completo".equals(nivel)) o.remove("foto_miniatura");
            o.put("consentimento", nivel);
            regs.put(o);
        }
        return new JSONObject().put("esquema", 1).put("app", app).put("enviado_em", agoraISO())
                .put("n", regs.length()).put("registros", regs).toString();
    }

    static int postar(String endpoint, byte[] corpo) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(endpoint).openConnection();
        try {
            h.setRequestMethod("POST");
            h.setConnectTimeout(20000);
            h.setReadTimeout(60000);
            // o Apps Script grava ao receber o POST e responde com redirecionamento (302)
            h.setInstanceFollowRedirects(false);
            h.setDoOutput(true);
            h.setFixedLengthStreamingMode(corpo.length);
            h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream o = h.getOutputStream()) {
                o.write(corpo);
            }
            return h.getResponseCode();
        } finally {
            h.disconnect();
        }
    }

    /** Roda no trabalho agendado. Devolve false para o sistema tentar de novo mais tarde. */
    static boolean enviarPendentes(Context c) {
        if (!autorizado(c)) return true;
        BancoColeta banco = new BancoColeta(c);
        try {
            String endpoint = config(c).optString("endpoint", "").trim();
            if (!endpoint.startsWith("https://")) {
                notificarEmail(c, banco.contar("estado = " + BancoColeta.PENDENTE));
                prefs(c).edit().putLong("ultimo_envio", System.currentTimeMillis()).apply();
                return true;
            }
            String app = c.getString(R.string.app_name) + " " + versao(c);
            for (List<String[]> lote = banco.pendentes(LOTE); !lote.isEmpty(); lote = banco.pendentes(LOTE)) {
                int codigo = postar(endpoint, montarEnvio(lote, consentimento(c), app).getBytes(StandardCharsets.UTF_8));
                if (codigo != 200 && codigo != 302) return false;
                List<String> ids = new ArrayList<>();
                for (String[] l : lote) ids.add(l[0]);
                banco.marcar(ids, BancoColeta.ENVIADO, agoraISO());
            }
            prefs(c).edit().putLong("ultimo_envio", System.currentTimeMillis()).apply();
            return true;
        } catch (IOException | JSONException | RuntimeException e) {
            return false;  // roda fora da tela: qualquer falha vira "tenta de novo depois", nunca fecha o app
        } finally {
            banco.close();
        }
    }

    /** Sem servidor configurado: notificação que abre o e-mail com as análises anexadas. */
    static void notificarEmail(Context c, int pendentes) {
        if (pendentes <= 0) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CANAL, "Envio para a pesquisa", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent abrir = new Intent(c, MainActivity.class).setAction(ACAO_EMAIL)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 1, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CANAL) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle(pendentes + (pendentes == 1 ? " análise nova" : " análises novas") + " para a pesquisa")
                .setContentText("Toque para enviar por e-mail.")
                .setContentIntent(pi)
                .setAutoCancel(true);
        try {
            nm.notify(ID_TRABALHO, b.build());
        } catch (SecurityException e) {
            // notificações desligadas: o envio fica disponível em Sobre → Enviar agora
        }
    }

    static JSONObject estado(Context c) {
        BancoColeta banco = new BancoColeta(c);
        try {
            JSONObject o = new JSONObject();
            o.put("total", banco.contar(null));
            o.put("pendentes", banco.contar("estado = " + BancoColeta.PENDENTE));
            o.put("rotulados", banco.contar("confirmado = 1"));
            o.put("consentimento", consentimento(c));
            o.put("ultimo_envio", prefs(c).getLong("ultimo_envio", 0));
            o.put("servidor", config(c).optString("endpoint", "").startsWith("https://"));
            return o;
        } catch (JSONException e) {
            return new JSONObject();
        } finally {
            banco.close();
        }
    }
}
