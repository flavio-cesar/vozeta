package io.github.flaviocesar.roteiros;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.SurfaceTexture;
import android.os.Bundle;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.GlobalHistogramBinarizer;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.Collections;
import java.util.List;

/** Lê o QR Code do painel. A imagem não sai daqui nem é guardada. */
@SuppressWarnings("deprecation") // a API antiga de câmera funciona em todo Android que atendemos, com muito menos código
public final class Camera extends Activity implements TextureView.SurfaceTextureListener {
    static final int SEM_CAMERA = 9;
    private android.hardware.Camera camera;
    private TextureView imagem;
    private FrameLayout fundo;
    private volatile boolean achou;
    private volatile boolean outroJeito;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        fundo = new FrameLayout(this);
        fundo.setBackgroundColor(Color.BLACK);
        imagem = new TextureView(this);
        fundo.addView(imagem, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        fundo.addView(new Mira(this), new FrameLayout.LayoutParams(-1, -1));
        TextView t = new TextView(this);
        t.setText(R.string.mira);
        t.setTextColor(Color.WHITE);
        t.setTextSize(18);
        t.setGravity(Gravity.CENTER);
        int m = dp(32);
        FrameLayout.LayoutParams onde = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        onde.setMargins(m, m, m, dp(96));
        fundo.addView(t, onde);
        setContentView(fundo);
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) imagem.setSurfaceTextureListener(this);
        else requestPermissions(new String[] {Manifest.permission.CAMERA}, 1);
    }

    private int dp(int x) { return Math.round(x * getResources().getDisplayMetrics().density); }

    @Override public void onRequestPermissionsResult(int p, String[] q, int[] r) {
        if (r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED) {
            imagem.setSurfaceTextureListener(this);
            if (imagem.isAvailable()) onSurfaceTextureAvailable(imagem.getSurfaceTexture(), imagem.getWidth(), imagem.getHeight());
        } else desistir();
    }

    private void desistir() {
        setResult(SEM_CAMERA);
        finish();
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int l, int a) {
        if (camera != null) return;
        try {
            android.hardware.Camera.CameraInfo i = new android.hardware.Camera.CameraInfo();
            int qual = 0;
            for (int k = 0; k < android.hardware.Camera.getNumberOfCameras(); k++) {
                android.hardware.Camera.getCameraInfo(k, i);
                if (i.facing == android.hardware.Camera.CameraInfo.CAMERA_FACING_BACK) { qual = k; break; }
            }
            android.hardware.Camera.getCameraInfo(qual, i);
            camera = android.hardware.Camera.open(qual);
            android.hardware.Camera.Parameters p = camera.getParameters();
            android.hardware.Camera.Size melhor = null;
            for (android.hardware.Camera.Size x : p.getSupportedPreviewSizes())
                if (melhor == null || Math.abs(x.width * x.height - 1280 * 720) < Math.abs(melhor.width * melhor.height - 1280 * 720)) melhor = x;
            p.setPreviewSize(melhor.width, melhor.height);
            List<String> focos = p.getSupportedFocusModes();
            if (focos != null && focos.contains(android.hardware.Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                p.setFocusMode(android.hardware.Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(p);
            boolean frente = i.facing == android.hardware.Camera.CameraInfo.CAMERA_FACING_FRONT;
            camera.setDisplayOrientation(frente ? (360 - i.orientation) % 360 : i.orientation);
            // Cobre a tela inteira sem esticar: a imagem vem deitada, a tela está em pé.
            float razao = (float) melhor.width / melhor.height;
            int lt = fundo.getWidth(), at = fundo.getHeight();
            int larg = Math.max(lt, Math.round(at / razao));
            imagem.setLayoutParams(new FrameLayout.LayoutParams(larg, Math.round(larg * razao), Gravity.CENTER));
            camera.setPreviewTexture(s);
            camera.startPreview();
            olhar(melhor.width, melhor.height);
        } catch (java.io.IOException | RuntimeException e) {
            android.util.Log.w("painel", "camera", e);
            desistir();
        }
    }

    private void olhar(int l, int a) {
        android.hardware.Camera c = camera;
        if (c == null || achou) return;
        c.setOneShotPreviewCallback((b, x) -> Ligacao.FIOS.execute(() -> {
            String texto = null;
            try {
                PlanarYUVLuminanceSource f = new PlanarYUVLuminanceSource(b, l, a, 0, 0, l, a, false);
                // Um separa melhor com sombra; o outro, com a tela borrada. Vai alternando.
                outroJeito = !outroJeito;
                texto = new QRCodeReader().decode(new BinaryBitmap(outroJeito ? new HybridBinarizer(f) : new GlobalHistogramBinarizer(f)), Collections.singletonMap(DecodeHintType.TRY_HARDER, true)).getText();
            } catch (ReaderException e) {
                // ainda não apareceu
            }
            // Outro QR Code qualquer não interessa: continua olhando.
            String t = texto;
            boolean serve = Ligacao.lerConvite(t) != null;
            runOnUiThread(() -> {
                if (isDestroyed() || achou) return;
                if (serve) {
                    achou = true;
                    setResult(RESULT_OK, new Intent().putExtra("texto", t));
                    finish();
                } else olhar(l, a);
            });
        }));
    }

    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { parar(); return true; }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int l, int a) {}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s) {}
    @Override protected void onStop() { super.onStop(); if (camera != null) { parar(); finish(); } }

    private void parar() {
        if (camera == null) return;
        camera.setOneShotPreviewCallback(null);
        camera.stopPreview();
        camera.release();
        camera = null;
    }

    /** Escurece em volta do quadrado onde o código deve ficar. */
    private static final class Mira extends View {
        private final Paint furo = new Paint(Paint.ANTI_ALIAS_FLAG);
        Mira(android.content.Context c) {
            super(c);
            setLayerType(LAYER_TYPE_HARDWARE, null);
            furo.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        }
        @Override protected void onDraw(Canvas c) {
            c.drawColor(0x99000000);
            float lado = getWidth() * 0.76f, x = (getWidth() - lado) / 2, y = (getHeight() - lado) * 0.42f, r = lado * 0.08f;
            c.drawRoundRect(x, y, x + lado, y + lado, r, r, furo);
        }
    }
}
