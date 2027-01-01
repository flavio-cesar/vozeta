package io.github.flaviocesar.roteiros;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/** A tela do painel, servida de dentro do aplicativo, com microfone e arquivos do Android. */
public final class Tela extends Activity {
    // Domínio reservado para isto: o navegador trata como endereço seguro e nenhum site responde por ele.
    private static final String CASA = "https://appassets.androidplatform.net";
    private static final int ESCOLHER = 1, MICROFONE = 2, LER = 3;
    private FrameLayout fundo;
    private WebView web;
    private Microfone microfone;
    private String querMicrofone;
    private ValueCallback<Uri[]> querArquivo;
    // A espera por novidade fica presa até 25 s, e um áudio leva minutos: cada um tem a
    // sua conversa, para um roteiro novo nunca esperar.
    private Canal dados, espera, audio;
    private Network agora;
    private final ConnectivityManager.NetworkCallback rede = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) { trocou(n); }
        @Override public void onLost(Network n) { trocou(null); }
        // O Android conta a rede atual assim que alguém pergunta. Isso não é troca de
        // rede: tratar como se fosse derrubava a conversa que estava acabando de abrir.
        private synchronized void trocou(Network nova) {
            if (nova != null && nova.equals(agora)) return;
            agora = nova;
            Ligacao.redeMudou();
            largar();
            contar("rede", "");
        }
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        fundo = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            fundo.setOnApplyWindowInsetsListener((v, i) -> {
                Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(x.left, x.top, x.right, x.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(fundo);
        dados = new Canal(this, 20000);
        espera = new Canal(this, 40000);
        audio = new Canal(this, 60000);
        montar();
        cores(false);
        agora = getSystemService(ConnectivityManager.class).getActiveNetwork();
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(rede);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void montar() {
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.fundo));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100); // o tamanho da letra é escolhido no leitor
        web.addJavascriptInterface(new Ponte(), "Nativo");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest p) { return servir(p.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest p) { return !p.getUrl().toString().startsWith(CASA + "/"); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                soltar(); // os blocos já guardados voltam como gravação para recuperar
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> r, FileChooserParams p) {
                if (querArquivo != null) querArquivo.onReceiveValue(null);
                querArquivo = r;
                String tipo = p.getAcceptTypes().length > 0 && p.getAcceptTypes()[0].startsWith("audio") ? "audio/*" : "*/*";
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo)
                            .putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildDocumentUri("com.android.providers.downloads.documents", "downloads")), ESCOLHER);
                } catch (ActivityNotFoundException e) {
                    querArquivo = null;
                    return false;
                }
                return true;
            }
        });
        fundo.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(CASA + "/index.html");
    }

    private WebResourceResponse servir(Uri u) {
        String c = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
        if ("appassets.androidplatform.net".equals(u.getHost()) && !c.contains("..")) {
            try {
                String t = c.endsWith(".html") ? "text/html" : c.endsWith(".js") ? "text/javascript" : c.endsWith(".css") ? "text/css"
                        : c.endsWith(".webp") ? "image/webp" : c.endsWith(".woff2") ? "font/woff2" : c.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
                WebResourceResponse r = new WebResourceResponse(t, t.startsWith("text") ? "utf-8" : null, getAssets().open("web" + c));
                Map<String, String> h = new HashMap<>();
                // Os arquivos com resumo no nome nunca mudam; a página, sim, a cada versão.
                h.put("Cache-Control", c.endsWith(".html") ? "no-cache" : "max-age=31536000, immutable");
                h.put("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' blob: data:");
                r.setResponseHeaders(h);
                return r;
            } catch (IOException e) { /* não existe: cai no 404 */ }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Nao existe", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private void cores(boolean escuro) {
        fundo.setBackgroundColor(getColor(escuro ? R.color.escuro : R.color.fundo));
        if (Build.VERSION.SDK_INT >= 30) {
            int claras = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(escuro ? 0 : claras, claras);
        } else {
            int cor = getColor(escuro ? R.color.escuro : R.color.fundo);
            getWindow().setStatusBarColor(cor);
            getWindow().setNavigationBarColor(cor);
            getWindow().getDecorView().setSystemUiVisibility(escuro ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.voltar ? voltar() : false", r -> {
            if ("true".equals(r)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    // Gravando, a página continua viva fora da tela: é ela que guarda cada bloco.
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { super.onPause(); if (microfone == null) web.onPause(); }
    @Override protected void onDestroy() { super.onDestroy(); getSystemService(ConnectivityManager.class).unregisterNetworkCallback(rede); dados.acabar(); espera.acabar(); audio.acabar(); soltar(); web.destroy(); }

    private void contar(String funcao, Object valor) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript("window.nativo && nativo." + funcao + " && nativo." + funcao + "(" + (valor instanceof String ? JSONObject.quote((String) valor) : valor) + ")", null);
        });
    }

    // ---- computador ----

    private void largar() { dados.largar(); espera.largar(); audio.largar(); }

    private void ligar(Ligacao.Convite c) {
        if (c == null) { contar("ligou", "codigo"); return; }
        Ligacao.FIOS.execute(() -> {
            String r = "ok";
            try {
                String nome = Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME);
                if (Ligacao.parear(this, c, nome == null || nome.trim().isEmpty() ? Build.MODEL : nome)) r = "mesmo";
                Ligacao.redeMudou();
                largar();
            } catch (Exception e) {
                android.util.Log.w("roteiros", "ligar", e);
                r = porque(e);
            }
            contar("ligou", r);
        });
    }

    private String porque(Throwable e) {
        return !(e instanceof Ligacao.Recusado) && getSystemService(ConnectivityManager.class).getActiveNetwork() == null ? "semrede" : Ligacao.motivo(e);
    }

    /** Sem resposta, o estado é -1 (o computador desligou este celular) ou 0, e aí o corpo é o motivo. */
    private void responder(int id, Canal.Resposta r, IOException erro) {
        boolean cortado = erro instanceof Ligacao.Cortado && Ligacao.cortouMesmo(this, (Ligacao.Cortado) erro);
        if (cortado) Ligacao.esquecer(this);
        int estado = r != null ? r.estado : cortado ? -1 : 0;
        String corpo = r == null ? porque(erro) : Base64.encodeToString(r.corpo, Base64.NO_WRAP);
        long total = r == null ? 0 : r.total;
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("nativo.resposta(" + id + "," + estado + ",'" + corpo + "'," + total + ")", null); });
    }

    // ---- microfone ----

    private void soltar() {
        if (microfone != null) microfone.parar();
        microfone = null;
        stopService(new Intent(this, Gravando.class));
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void abrirMicrofone(String escolhido) {
        soltar();
        try {
            startForegroundService(new Intent(this, Gravando.class));
            microfone = new Microfone(this, escolhido, new Microfone.Ouvinte() {
                @Override public void bloco(byte[] pcm, int ms) {
                    String x = Base64.encodeToString(pcm, Base64.NO_WRAP);
                    runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("nativo.bloco('" + x + "'," + ms + ")", null); });
                }
                @Override public void acabou(boolean falha) { contar("acabou", falha); }
            });
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            contar("pronto", microfone.taxa);
        } catch (RuntimeException e) {
            android.util.Log.w("roteiros", "microfone", e);
            soltar();
            contar("negado", "NotReadableError");
        }
    }

    @Override public void onRequestPermissionsResult(int pedido, String[] p, int[] r) {
        if (pedido != MICROFONE || querMicrofone == null) return;
        String m = querMicrofone;
        querMicrofone = null;
        if (r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED) abrirMicrofone(m);
        else contar("negado", "NotAllowedError");
    }

    @Override protected void onActivityResult(int pedido, int r, Intent i) {
        super.onActivityResult(pedido, r, i);
        if (pedido == LER) {
            if (r == RESULT_OK && i != null) contar("leu", i.getStringExtra("texto"));
            else if (r == Camera.SEM_CAMERA) contar("semCamera", "");
            return;
        }
        if (pedido != ESCOLHER || querArquivo == null) return;
        querArquivo.onReceiveValue(r == RESULT_OK && i != null && i.getData() != null ? new Uri[] {i.getData()} : null);
        querArquivo = null;
    }

    /** O que a página pode pedir ao celular. Só a página de dentro do aplicativo é carregada. */
    private final class Ponte {
        private final Map<Integer, Object[]> abertos = new HashMap<>();
        private int proximo;

        @JavascriptInterface public String microfones() { return Microfone.lista(Tela.this); }
        @JavascriptInterface public void abrir(String escolhido) {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { abrirMicrofone(escolhido); return; }
                querMicrofone = escolhido;
                requestPermissions(Build.VERSION.SDK_INT >= 33
                        ? new String[] {Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS}
                        : new String[] {Manifest.permission.RECORD_AUDIO}, MICROFONE);
            });
        }
        @JavascriptInterface public void fechar() { runOnUiThread(Tela.this::soltar); }
        @JavascriptInterface public void escuro(boolean sim) { runOnUiThread(() -> cores(sim)); }

        @JavascriptInterface public String ligacao() {
            try {
                return new JSONObject().put("ligado", Ligacao.existe(Tela.this)).put("nome", Ligacao.nome(Tela.this)).toString();
            } catch (org.json.JSONException e) { return "{}"; }
        }
        @JavascriptInterface public void parear(String texto) { ligar(Ligacao.lerConvite(texto)); }
        @JavascriptInterface public void digitar(String endereco, String codigo) { ligar(Ligacao.digitado(endereco, codigo)); }
        @JavascriptInterface public void lerQR() { runOnUiThread(() -> startActivityForResult(new Intent(Tela.this, Camera.class), LER)); }
        /** Só lê a área de transferência quando a pessoa toca em Colar. */
        @JavascriptInterface public void colar() {
            runOnUiThread(() -> {
                ClipData d = getSystemService(ClipboardManager.class).getPrimaryClip();
                CharSequence t = d == null || d.getItemCount() == 0 ? "" : d.getItemAt(0).coerceToText(Tela.this);
                contar("colou", t == null ? "" : t.toString());
            });
        }
        @JavascriptInterface public void desligar() { Ligacao.esquecer(Tela.this); largar(); }
        @JavascriptInterface public void pedir(int id, String canal, String metodo, String caminho, String corpo) {
            if (!metodo.matches("GET|PUT") || !caminho.matches("/api/[\\w/?&=.-]+")) { responder(id, null, new IOException("pedido")); return; }
            (canal.equals("espera") ? espera : canal.equals("audio") ? audio : dados).pedir(metodo, caminho, Base64.decode(corpo, Base64.DEFAULT), (r, e) -> responder(id, r, e));
        }

        @JavascriptInterface public double livre() { return (double) getFilesDir().getUsableSpace(); }

        /** Cria um arquivo em Downloads. Devolve um número, ou -1. */
        @JavascriptInterface public synchronized int criar(String pasta, String nome, String tipo) {
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, limpar(nome));
                v.put(MediaStore.Downloads.MIME_TYPE, tipo);
                StringBuilder onde = new StringBuilder(Environment.DIRECTORY_DOWNLOADS);
                for (String p : pasta.split("/")) if (!limpar(p).isEmpty()) onde.append('/').append(limpar(p));
                v.put(MediaStore.Downloads.RELATIVE_PATH, onde.toString());
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                abertos.put(++proximo, new Object[] {u, getContentResolver().openOutputStream(u), tipo});
                return proximo;
            } catch (IOException | RuntimeException e) {
                android.util.Log.w("roteiros", "criar", e);
                return -1;
            }
        }
        private String limpar(String s) {
            String x = s.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").trim();
            while (x.startsWith(".")) x = x.substring(1);
            return x.length() > 120 ? x.substring(x.length() - 120) : x;
        }
        @JavascriptInterface public synchronized boolean escrever(int id, String b64) {
            try {
                ((OutputStream) abertos.get(id)[1]).write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (IOException | RuntimeException e) { return false; }
        }
        /** Termina o arquivo. Se algo falhou, apaga o pedaço em vez de deixar um arquivo quebrado. */
        @JavascriptInterface public synchronized boolean terminar(int id, boolean certo, boolean enviar) {
            Object[] a = abertos.remove(id);
            if (a == null) return false;
            Uri u = (Uri) a[0];
            try { ((OutputStream) a[1]).close(); } catch (IOException e) { certo = false; }
            if (!certo) { getContentResolver().delete(u, null, null); return false; }
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(u, v, null, null);
            if (enviar) {
                Intent i = new Intent(Intent.ACTION_SEND).setType((String) a[2]).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(android.content.ClipData.newUri(getContentResolver(), "", u));
                runOnUiThread(() -> startActivity(Intent.createChooser(i, getString(R.string.compartilhar))));
            }
            return true;
        }
    }
}
