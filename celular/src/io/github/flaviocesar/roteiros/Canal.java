package io.github.flaviocesar.roteiros;

import android.content.Context;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLSocket;

/** Pedidos ao computador, um de cada vez, na mesma conversa enquanto ela durar. */
final class Canal {
    static final class Resposta {
        int estado;
        long total;
        byte[] corpo;
    }

    interface Pronto { void fim(Resposta r, IOException erro); }

    private static final int MAIOR = 64 << 20;
    private final Context ctx;
    private final int prazo;
    private final ExecutorService fio = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "canal");
        t.setDaemon(true);
        return t;
    });
    private volatile SSLSocket s;
    private InputStream entra;

    Canal(Context c, int prazo) { ctx = c.getApplicationContext(); this.prazo = prazo; }

    void pedir(String metodo, String caminho, byte[] corpo, Pronto p) {
        fio.execute(() -> {
            try {
                p.fim(tentar(metodo, caminho, corpo), null);
            } catch (IOException | RuntimeException e) {
                largar();
                p.fim(null, e instanceof IOException ? (IOException) e : new IOException(e));
            }
        });
    }

    private Resposta tentar(String metodo, String caminho, byte[] corpo) throws IOException {
        if (s != null) {
            try {
                return trocar(metodo, caminho, corpo);
            } catch (IOException e) {
                largar(); // a conversa antiga morreu parada: abre outra e repete uma vez
            }
        }
        SSLSocket nova = Ligacao.conversar(ctx, "TELA", "");
        nova.setSoTimeout(prazo);
        entra = new BufferedInputStream(nova.getInputStream(), 65536);
        s = nova;
        return trocar(metodo, caminho, corpo);
    }

    private Resposta trocar(String metodo, String caminho, byte[] corpo) throws IOException {
        SSLSocket meu = s;
        if (meu == null) throw new IOException("largada");
        ByteArrayOutputStream b = new ByteArrayOutputStream(corpo.length + 256);
        b.write((metodo + " " + caminho + " HTTP/1.1\r\nHost: computador\r\nContent-Length: " + corpo.length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        b.write(corpo);
        OutputStream sai = meu.getOutputStream();
        sai.write(b.toByteArray());
        sai.flush();

        Resposta r = new Resposta();
        long tamanho = -1;
        boolean pedacos = false, fecha = false;
        String l = Ligacao.linha(entra).trim();
        if (!l.startsWith("HTTP/1.1 ") || l.length() < 12) throw new IOException("resposta estranha");
        try {
            r.estado = Integer.parseInt(l.substring(9, 12));
            while (!(l = Ligacao.linha(entra).trim()).isEmpty()) {
                int i = l.indexOf(':');
                if (i < 0) continue;
                String nome = l.substring(0, i).toLowerCase(java.util.Locale.ROOT), valor = l.substring(i + 1).trim();
                if (nome.equals("content-length")) tamanho = Long.parseLong(valor);
                else if (nome.equals("x-total")) r.total = Long.parseLong(valor);
                else if (nome.equals("transfer-encoding")) pedacos = valor.equalsIgnoreCase("chunked");
                else if (nome.equals("connection")) fecha = valor.equalsIgnoreCase("close");
            }
            ByteArrayOutputStream tudo = new ByteArrayOutputStream(tamanho > 0 && tamanho <= MAIOR ? (int) tamanho : 1024);
            if (pedacos) {
                for (int n; (n = Integer.parseInt(Ligacao.linha(entra).trim(), 16)) > 0; Ligacao.linha(entra)) copiar(tudo, n);
                while (!Ligacao.linha(entra).trim().isEmpty()) { /* rodapé */ }
            } else if (r.estado != 204 && r.estado != 304) {
                if (tamanho < 0) throw new IOException("sem tamanho");
                copiar(tudo, tamanho);
            }
            r.corpo = tudo.toByteArray();
        } catch (NumberFormatException e) {
            throw new IOException("resposta estranha");
        }
        if (fecha) largar();
        return r;
    }

    private void copiar(ByteArrayOutputStream para, long n) throws IOException {
        if (n < 0 || para.size() + n > MAIOR) throw new IOException("grande demais");
        byte[] b = new byte[16384];
        while (n > 0) {
            int x = entra.read(b, 0, (int) Math.min(n, b.length));
            if (x < 0) throw new EOFException();
            para.write(b, 0, x);
            n -= x;
        }
    }

    /** Fecha a conversa. Quem estiver esperando nela recebe erro na hora. */
    void largar() {
        SSLSocket x = s;
        s = null;
        if (x != null) Ligacao.FIOS.execute(() -> { try { x.close(); } catch (IOException e) { /* já foi */ } });
    }
    void acabar() { largar(); fio.shutdownNow(); }
}
