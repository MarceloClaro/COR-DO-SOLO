package org.geomaker.solo;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONException;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * GeoMaker Solo – app offline. Mostra o app web (pasta SOIL/web, empacotada nos assets)
 * num WebView servido por https://appassets.androidplatform.net, sem acesso à rede.
 * Autor: Prof. Marcelo Claro.
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    static final String INICIO = "https://" + HOST + "/index.html";
    /* Serviços públicos do levantamento automático do território (dados/territorio.json, "hosts").
     * Só as coordenadas do ponto vão nessas consultas; qualquer outro endereço continua bloqueado. */
    static final java.util.Set<String> HOSTS_TERRITORIO = new java.util.HashSet<>(java.util.Arrays.asList(
            "geo.anm.gov.br", "pamgia.ibama.gov.br", "geoserver.car.gov.br", "geoservicos.ibge.gov.br",
            "rest.isric.org", "modis.ornl.gov", "s3.amazonaws.com", "gibs.earthdata.nasa.gov"));
    private static final int PEDIDO_ARQUIVO = 1;
    private static final int PEDIDO_LOCAL = 2;
    private static final int PEDIDO_SALVAR = 3;
    private static final int PEDIDO_NOTIFICACAO = 4;

    private WebView web;
    private ValueCallback<Uri[]> retornoArquivo;
    private File fotoArquivo;
    private Uri fotoUri;
    private GeolocationPermissions.Callback retornoLocal;
    private String origemLocal;
    private File arquivoASalvar;
    private BancoColeta banco;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        ProvedorFotos.limpar(this);

        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(getColor(R.color.fundo));
        web = new WebView(this);
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(raiz);
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15+: a tela vai de borda a borda; afasta o conteúdo das barras do sistema e do teclado.
            raiz.setOnApplyWindowInsetsListener((v, ins) -> {
                Insets i = ins.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                        | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        web.addJavascriptInterface(new Ponte(), "GeoAndroid");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Cromo());
        if (estado == null || web.restoreState(estado) == null) web.loadUrl(INICIO);

        // envio diário (12 h) das análises para a pesquisa, só com consentimento
        banco = new BancoColeta(this);
        Coleta.agendar(this);
        if (Coleta.autorizado(this) && Coleta.devoEnviar(this)) Coleta.agendarTrabalho(this);
        tratarIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        tratarIntent(i);
    }

    private void tratarIntent(Intent i) {
        if (i != null && Coleta.ACAO_EMAIL.equals(i.getAction())) {
            i.setAction(null);
            enviarPorEmail();
        }
    }

    /** Sem servidor: prepara um e-mail com as análises pendentes anexadas (JSON) e marca como exportadas. */
    private void enviarPorEmail() {
        if (!Coleta.autorizado(this)) {
            Toast.makeText(this, "Ative o envio em Sobre → Dados para pesquisa.", Toast.LENGTH_LONG).show();
            return;
        }
        List<String[]> pend = banco.pendentes(2000);
        if (pend.isEmpty()) {
            Toast.makeText(this, "Nenhuma análise nova para enviar.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String dia = Coleta.agoraISO().substring(0, 10);
            File f = new File(ProvedorFotos.pastaExportados(this), "geomaker_analises_" + dia + ".json");
            String app = getString(R.string.app_name) + " " + Coleta.versao(this);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(Coleta.montarEnvio(pend, Coleta.consentimento(this), app).getBytes(StandardCharsets.UTF_8));
            }
            Uri u = ProvedorFotos.uriExportado(f);
            String para = Coleta.config(this).optString("email_destino", "").trim();
            Intent i = new Intent(Intent.ACTION_SEND).setType("application/json")
                    .putExtra(Intent.EXTRA_SUBJECT, "GeoMaker Solo – " + pend.size() + " análises (" + dia + ")")
                    .putExtra(Intent.EXTRA_TEXT, pend.size() + " análises de solo do GeoMaker Solo para a pesquisa, no anexo (JSON). "
                            + "Enviado com o consentimento de quem usa o app.")
                    .putExtra(Intent.EXTRA_STREAM, u);
            if (!para.isEmpty()) i.putExtra(Intent.EXTRA_EMAIL, new String[]{para});
            i.setClipData(ClipData.newRawUri(f.getName(), u));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(i, "Enviar análises por e-mail"));
            List<String> ids = new ArrayList<>();
            for (String[] l : pend) ids.add(l[0]);
            banco.marcar(ids, BancoColeta.EXPORTADO, Coleta.agoraISO());
        } catch (IOException | JSONException | ActivityNotFoundException e) {
            Toast.makeText(this, "Não foi possível preparar o e-mail.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle saida) {
        super.onSaveInstanceState(saida);
        web.saveState(saida);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        if (banco != null) banco.close();
        super.onDestroy();
    }

    /** Voltar fecha a janela aberta (histórico/sobre); sem janela aberta, sai do app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript(
                "(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return 1;}return 0;})()",
                r -> {
                    if (!"1".equals(r)) finish();
                });
    }

    // ------------------------------------------------------------ assets locais --
    private class Cliente extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) {
                if ("https".equals(u.getScheme()) && HOSTS_TERRITORIO.contains(u.getHost())) {
                    return null;  // levantamento do território: a WebView busca direto, com CORS
                }
                return vazio(403, "Forbidden");  // nada mais sai para a internet
            }
            String caminho = u.getPath();
            if (caminho == null || caminho.equals("/")) caminho = "/index.html";
            if (caminho.contains("..")) return vazio(404, "Not Found");
            try {
                InputStream in = getAssets().open(caminho.substring(1));
                String tipo = tipo(caminho);
                return new WebResourceResponse(tipo, tipo.startsWith("image/") ? null : "UTF-8", in);
            } catch (IOException e) {
                return vazio(404, "Not Found");
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            if (HOST.equals(req.getUrl().getHost())) return false;
            abrirExterno(req.getUrl());
            return true;
        }
    }

    private static WebResourceResponse vazio(int codigo, String motivo) {
        return new WebResourceResponse("text/plain", "UTF-8", codigo, motivo, null,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String tipo(String caminho) {
        String c = caminho.toLowerCase(Locale.ROOT);
        if (c.endsWith(".html")) return "text/html";
        if (c.endsWith(".js")) return "application/javascript";
        if (c.endsWith(".css")) return "text/css";
        if (c.endsWith(".json")) return "application/json";
        if (c.endsWith(".svg")) return "image/svg+xml";
        if (c.endsWith(".png")) return "image/png";
        if (c.endsWith(".jpg") || c.endsWith(".jpeg")) return "image/jpeg";
        if (c.endsWith(".wasm")) return "application/wasm";
        if (c.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    // ---------------------------------------------------- foto, câmera e GPS --
    private class Cromo extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (retornoArquivo != null) retornoArquivo.onReceiveValue(null);
            retornoArquivo = cb;
            boolean soImagem = aceitaSoImagem(p.getAcceptTypes());
            boolean varias = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
            // planilha de metadados (CSV): qualquer arquivo; o app confere o conteúdo
            Intent galeria = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType(soImagem ? "image/*" : "*/*");
            if (varias) galeria.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            String titulo = !soImagem ? "Escolher planilha" : varias ? "Escolher fotos do lote" : "Escolher foto do solo";
            Intent camera = soImagem && !varias ? intentCamera() : null;
            Intent escolha;
            if (p.isCaptureEnabled() && camera != null) {
                escolha = camera;
            } else {
                escolha = Intent.createChooser(galeria, titulo);
                if (camera != null) escolha.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
            }
            try {
                startActivityForResult(escolha, PEDIDO_ARQUIVO);
            } catch (ActivityNotFoundException e) {
                try {
                    startActivityForResult(Intent.createChooser(galeria, titulo), PEDIDO_ARQUIVO);
                } catch (ActivityNotFoundException e2) {
                    retornoArquivo = null;
                    cb.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "Nenhum app de câmera ou de arquivos encontrado.",
                            Toast.LENGTH_LONG).show();
                }
            }
            return true;
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origem, GeolocationPermissions.Callback cb) {
            if (temLocalizacao()) {
                cb.invoke(origem, true, false);
                return;
            }
            retornoLocal = cb;
            origemLocal = origem;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, PEDIDO_LOCAL);
        }
    }

    /** O campo aceita só imagens (foto) ou também outros tipos (planilha CSV)? */
    private static boolean aceitaSoImagem(String[] aceitos) {
        if (aceitos == null) return true;
        for (String a : aceitos) {
            if (a == null) continue;
            for (String t : a.split(",")) {
                t = t.trim().toLowerCase(Locale.ROOT);
                if (!t.isEmpty() && !t.startsWith("image/")) return false;
            }
        }
        return true;
    }

    private Intent intentCamera() {
        try {
            fotoArquivo = File.createTempFile("foto_", ".jpg", ProvedorFotos.pasta(this));
        } catch (IOException e) {
            fotoArquivo = null;
            fotoUri = null;
            return null;
        }
        fotoUri = ProvedorFotos.uriPara(fotoArquivo);
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, fotoUri);
        i.setClipData(ClipData.newRawUri("foto", fotoUri));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return i;
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido == PEDIDO_SALVAR) {
            File f = arquivoASalvar;
            arquivoASalvar = null;
            if (resultado == RESULT_OK && dados != null && dados.getData() != null && f != null) gravarEm(f, dados.getData());
            return;
        }
        if (pedido != PEDIDO_ARQUIVO || retornoArquivo == null) {
            super.onActivityResult(pedido, resultado, dados);
            return;
        }
        List<Uri> escolhidas = new ArrayList<>();
        if (resultado == RESULT_OK) {
            if (dados != null && dados.getClipData() != null) {
                ClipData clip = dados.getClipData();  // várias fotos (lote)
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) escolhidas.add(u);
                }
            }
            if (escolhidas.isEmpty() && dados != null && dados.getData() != null) {
                escolhidas.add(dados.getData());  // galeria ou planilha
            }
            if (escolhidas.isEmpty() && fotoArquivo != null && fotoArquivo.length() > 0) {
                escolhidas.add(fotoUri);  // câmera
            }
        }
        retornoArquivo.onReceiveValue(escolhidas.isEmpty() ? null : escolhidas.toArray(new Uri[0]));
        retornoArquivo = null;
    }

    // ------------------------------------------- arquivos exportados (PDF, CSV) --
    /** Pergunta se o arquivo vai para uma pasta do aparelho ou para outro app. */
    private void oferecerArquivo(File f, String mime) {
        new AlertDialog.Builder(this)
                .setTitle(f.getName())
                .setItems(new CharSequence[]{"Salvar no aparelho", "Compartilhar (WhatsApp, e-mail, Drive…)"}, (d, qual) -> {
                    if (qual == 0) salvarComo(f, mime);
                    else compartilharArquivo(f, mime);
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void salvarComo(File f, String mime) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, f.getName());
        arquivoASalvar = f;
        try {
            startActivityForResult(i, PEDIDO_SALVAR);
        } catch (ActivityNotFoundException e) {
            arquivoASalvar = null;
            compartilharArquivo(f, mime);
        }
    }

    private void gravarEm(File f, Uri destino) {
        try (InputStream in = new FileInputStream(f); OutputStream out = getContentResolver().openOutputStream(destino)) {
            if (out == null) throw new IOException("destino indisponível");
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            Toast.makeText(this, "Arquivo salvo: " + f.getName(), Toast.LENGTH_LONG).show();
        } catch (IOException | SecurityException e) {
            Toast.makeText(this, "Não foi possível salvar o arquivo.", Toast.LENGTH_LONG).show();
        }
    }

    private void compartilharArquivo(File f, String mime) {
        Uri u = ProvedorFotos.uriExportado(f);
        Intent i = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u)
                .putExtra(Intent.EXTRA_SUBJECT, f.getName());
        i.setClipData(ClipData.newRawUri(f.getName(), u));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(i, f.getName()));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Nenhum app para receber o arquivo.", Toast.LENGTH_LONG).show();
        }
    }

    private boolean temLocalizacao() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int pedido, String[] permissoes, int[] resultados) {
        if (pedido == PEDIDO_LOCAL && retornoLocal != null) {
            retornoLocal.invoke(origemLocal, temLocalizacao(), false);
            retornoLocal = null;
        }
    }

    // ------------------------------------------------- ponte com o JavaScript --
    private void abrirExterno(Uri u) {
        String esquema = u.getScheme();
        if (!"https".equals(esquema) && !"http".equals(esquema)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Nenhum app para abrir o link.", Toast.LENGTH_LONG).show();
        }
    }

    private class Ponte {
        /** Compartilha o laudo (WhatsApp, e-mail, etc.). */
        @JavascriptInterface
        public void compartilhar(String titulo, String texto) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, titulo).putExtra(Intent.EXTRA_TEXT, texto);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, titulo)));
        }

        /** Recebe um arquivo gerado no app (laudo PDF, CSV, GeoJSON) e oferece salvar ou compartilhar. */
        @JavascriptInterface
        public void exportarArquivo(String nome, String mime, String base64) {
            String seguro = nome == null ? "" : nome.replaceAll("[^A-Za-z0-9._-]", "_").replaceAll("^\\.+", "");
            if (seguro.isEmpty()) seguro = "arquivo";
            String tipo = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File f = new File(ProvedorFotos.pastaExportados(MainActivity.this), seguro);
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(bytes);
                }
                runOnUiThread(() -> oferecerArquivo(f, tipo));
            } catch (IOException | IllegalArgumentException e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Não foi possível gerar o arquivo.",
                        Toast.LENGTH_LONG).show());
            }
        }

        /** Guarda no banco SQLite a análise já classificada (JSON de web/coleta.js). */
        @JavascriptInterface
        public void registrarAnalise(String json) {
            banco.registrar(json);
        }

        /** Consentimento LGPD: "completo", "resultados", "nao" ou "" (não respondeu). */
        @JavascriptInterface
        public void definirConsentimento(String nivel) {
            Coleta.definirConsentimento(MainActivity.this, nivel);
            if (Coleta.autorizado(MainActivity.this) && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PEDIDO_NOTIFICACAO));
            }
        }

        @JavascriptInterface
        public String estadoColeta() {
            return Coleta.estado(MainActivity.this).toString();
        }

        /** "Enviar agora" (Sobre): pelo servidor quando houver internet, ou por e-mail. */
        @JavascriptInterface
        public void enviarAgora() {
            runOnUiThread(() -> {
                if (!Coleta.autorizado(MainActivity.this)) {
                    Toast.makeText(MainActivity.this, "Escolha antes como contribuir com a pesquisa.", Toast.LENGTH_LONG).show();
                } else if (Coleta.config(MainActivity.this).optString("endpoint", "").startsWith("https://")) {
                    Coleta.agendarTrabalho(MainActivity.this);
                    Toast.makeText(MainActivity.this, "Envio agendado: sai assim que houver internet.", Toast.LENGTH_LONG).show();
                } else {
                    enviarPorEmail();
                }
            });
        }

        /** Abre links (ORCID, WhatsApp, site) no app apropriado. */
        @JavascriptInterface
        public void abrirLink(String url) {
            runOnUiThread(() -> abrirExterno(Uri.parse(url)));
        }
    }
}
