package io.github.flaviocesar.roteiros;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.AudioTimestamp;
import android.media.MediaRecorder;
import android.os.Process;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Lê o microfone sem tratamento e entrega blocos PCM de 16 bits. */
final class Microfone {
    interface Ouvinte {
        void bloco(byte[] pcm, int msPerdidos);
        void acabou(boolean porFalha);
    }
    private final AudioRecord audio;
    private final Ouvinte ouvinte;
    private final int folga;
    final int taxa;
    private volatile boolean lendo = true;
    private AudioManager.AudioRecordingCallback vigia;
    private final AudioManager central;

    @SuppressLint("MissingPermission") // a Tela só chama depois de ter a permissão
    Microfone(Context c, String escolhido, Ouvinte o) {
        central = c.getSystemService(AudioManager.class);
        AudioRecord a = null;
        for (int t : new int[] {48000, 44100}) {
            int minimo = AudioRecord.getMinBufferSize(t, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (minimo <= 0) continue;
            // Reconhecimento de voz é a fonte sem ganho automático e com volume utilizável em qualquer aparelho.
            // Quatro segundos de espera: a tela pode engasgar sem perder som.
            a = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, t, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(minimo, t * 2 * 4));
            if (a.getState() == AudioRecord.STATE_INITIALIZED) break;
            a.release();
            a = null;
        }
        if (a == null) throw new IllegalStateException("microfone");
        audio = a;
        taxa = a.getSampleRate();
        folga = a.getBufferSizeInFrames();
        ouvinte = o;
        for (AudioDeviceInfo d : central.getDevices(AudioManager.GET_DEVICES_INPUTS))
            if (String.valueOf(d.getId()).equals(escolhido)) a.setPreferredDevice(d);
        // Uma ligação ou outro gravador pode calar este sem avisar: o arquivo sairia mudo.
        vigia = new AudioManager.AudioRecordingCallback() {
            @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> lista) {
                for (AudioRecordingConfiguration x : lista)
                    if (x.getClientAudioSessionId() == audio.getAudioSessionId() && x.isClientSilenced()) lendo = false;
            }
        };
        central.registerAudioRecordingCallback(vigia, null);
        a.startRecording();
        if (a.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
            soltar();
            throw new IllegalStateException("ocupado");
        }
        new Thread(this::ler, "microfone").start();
    }

    private boolean pedidoDeParar;
    void parar() { pedidoDeParar = true; lendo = false; }

    private void ler() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        short[] b = new short[taxa / 10];
        AudioTimestamp quando = new AudioTimestamp();
        long lidos = 0, jaPerdidos = 0;
        boolean falha = false;
        while (lendo) {
            int n = audio.read(b, 0, b.length);
            if (n <= 0) { falha = true; break; }
            lidos += n;
            int ms = 0;
            // O contador do aparelho anda mesmo quando ninguém lê. Se passou da espera, houve som jogado fora.
            if (audio.getTimestamp(quando, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS) {
                long sumiu = quando.framePosition - lidos - folga - jaPerdidos;
                if (sumiu > taxa / 100) { jaPerdidos += sumiu; ms = (int) (sumiu * 1000 / taxa); }
            }
            ByteBuffer p = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN);
            p.asShortBuffer().put(b, 0, n);
            ouvinte.bloco(p.array(), ms);
        }
        soltar();
        ouvinte.acabou(falha || !pedidoDeParar);
    }

    private void soltar() {
        central.unregisterAudioRecordingCallback(vigia);
        try { audio.stop(); } catch (IllegalStateException e) { /* já tinha parado */ }
        audio.release();
    }

    static String lista(Context c) {
        JSONArray l = new JSONArray();
        for (AudioDeviceInfo d : c.getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_INPUTS)) {
            int nome = nome(d.getType());
            if (nome == 0) continue;
            String x = c.getString(nome);
            if (d.getType() != AudioDeviceInfo.TYPE_BUILTIN_MIC) x += " · " + d.getProductName();
            else if (!d.getAddress().isEmpty() && !d.getAddress().equals("bottom")) x += " (" + (d.getAddress().equals("back") ? "2" : d.getAddress()) + ")";
            try { l.put(new JSONObject().put("id", String.valueOf(d.getId())).put("name", x)); } catch (JSONException e) { throw new AssertionError(e); }
        }
        return l.toString();
    }
    private static int nome(int tipo) {
        switch (tipo) {
            case AudioDeviceInfo.TYPE_BUILTIN_MIC: return R.string.mic_celular;
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: return R.string.mic_fone;
            case AudioDeviceInfo.TYPE_USB_DEVICE: case AudioDeviceInfo.TYPE_USB_HEADSET: case AudioDeviceInfo.TYPE_USB_ACCESSORY: return R.string.mic_usb;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO: return R.string.mic_bluetooth;
            default: return 0;
        }
    }
}
