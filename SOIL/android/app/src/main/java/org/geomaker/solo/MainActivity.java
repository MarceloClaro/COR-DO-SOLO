package org.geomaker.solo;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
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

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;

/**
 * GeoMaker Solo – app offline. Mostra o app web (pasta SOIL/web, empacotada nos assets)
 * num WebView servido por https://appassets.androidplatform.net, sem acesso à rede.
 * Autor: Prof. Marcelo Claro.
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    static final String INICIO = "https://" + HOST + "/index.html";
    private static final int PEDIDO_ARQUIVO = 1;
    private static final int PEDIDO_LOCAL = 2;

    private WebView web;
    private ValueCallback<Uri[]> retornoArquivo;
    private File fotoArquivo;
    private Uri fotoUri;
    private GeolocationPermissions.Callback retornoLocal;
    private String origemLocal;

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
                return vazio(403, "Forbidden");  // nada sai para a internet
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
            Intent camera = intentCamera();
            Intent galeria = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            Intent escolha;
            if (p.isCaptureEnabled() && camera != null) {
                escolha = camera;
            } else {
                escolha = Intent.createChooser(galeria, "Escolher foto do solo");
                if (camera != null) escolha.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
            }
            try {
                startActivityForResult(escolha, PEDIDO_ARQUIVO);
            } catch (ActivityNotFoundException e) {
                try {
                    startActivityForResult(Intent.createChooser(galeria, "Escolher foto do solo"), PEDIDO_ARQUIVO);
                } catch (ActivityNotFoundException e2) {
                    retornoArquivo = null;
                    cb.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "Nenhum app de câmera ou galeria encontrado.",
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
        if (pedido != PEDIDO_ARQUIVO || retornoArquivo == null) {
            super.onActivityResult(pedido, resultado, dados);
            return;
        }
        Uri escolhida = null;
        if (resultado == RESULT_OK) {
            if (dados != null && dados.getData() != null) {
                escolhida = dados.getData();  // galeria
            } else if (fotoArquivo != null && fotoArquivo.length() > 0) {
                escolhida = fotoUri;  // câmera
            } else if (dados != null && dados.getClipData() != null && dados.getClipData().getItemCount() > 0) {
                escolhida = dados.getClipData().getItemAt(0).getUri();
            }
        }
        retornoArquivo.onReceiveValue(escolhida == null ? null : new Uri[]{escolhida});
        retornoArquivo = null;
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

        /** Abre links (ORCID, WhatsApp, site) no app apropriado. */
        @JavascriptInterface
        public void abrirLink(String url) {
            runOnUiThread(() -> abrirExterno(Uri.parse(url)));
        }
    }
}
