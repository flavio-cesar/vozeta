package io.github.flaviocesar.roteiros;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** Quem é o computador, onde ele fica e como falar com ele. */
final class Ligacao {
    static final int B64 = Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING;
    static final ExecutorService FIOS = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "roteiros");
        t.setDaemon(true);
        return t;
    });

    /** O painel não conhece mais este celular. Leva o token recusado: pode ser de uma ligação que já foi trocada. */
    static final class Cortado extends IOException {
        final String token;
        Cortado(String token) { super("cortado"); this.token = token; }
    }

    /** O código não serviu, e o painel disse por quê. */
    static final class Recusado extends IOException {
        final String motivo;
        Recusado(String motivo) { super(motivo); this.motivo = motivo; }
    }

    /** Não chegou ao computador. O motivo vira a frase na tela. */
    static final class Longe extends IOException {
        final String motivo;
        Longe(String motivo, Throwable causa) { super(motivo, causa); this.motivo = motivo; }
    }

    static String motivo(Throwable e) {
        return e instanceof Longe ? ((Longe) e).motivo : e instanceof Recusado ? ((Recusado) e).motivo : "longe";
    }

    private static SharedPreferences cofre(Context c) {
        return c.getApplicationContext().getSharedPreferences("ligacao", Context.MODE_PRIVATE);
    }

    static boolean existe(Context c) { return cofre(c).contains("token"); }
    static void esquecer(Context c) { cofre(c).edit().clear().commit(); }
    /** Só a recusa do token atual desliga este celular. A de uma conversa antiga, que chegou atrasada, não. */
    static boolean cortouMesmo(Context c, Cortado e) { return java.util.Objects.equals(e.token, cofre(c).getString("token", null)); }

    /** O nome do computador vem depois dos números, na lista de endereços. */
    static String nome(Context c) {
        String[] l = cofre(c).getString("lugares", "").split(",");
        for (String x : l) if (!x.isEmpty() && !x.startsWith(PONTE) && !x.matches("[0-9.]+")) return x;
        return "Computador";
    }

    // ---- convite ----

    static final class Convite {
        String codigo;
        byte[] digital; // nula quando a pessoa digitou o código curto
        int porta;
        final List<String> lugares = new ArrayList<>();
    }

    /** Lê o texto do QR Code. Aceita o texto no meio de uma mensagem colada. */
    static Convite lerConvite(String texto) {
        if (texto == null) return null;
        for (String t : new String[] {texto, texto.replaceAll("\\s+", "")}) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("ROTEIROS1([A-Z2-7]{60,})").matcher(t.toUpperCase(java.util.Locale.ROOT));
            if (!m.find()) continue;
            Convite c = abrirConvite(base32(m.group(1)));
            if (c != null) return c;
        }
        return null;
    }

    private static Convite abrirConvite(byte[] b) {
        try {
            int n = b.length - 3;
            byte[] conta = sha256(Arrays.copyOf(b, n));
            for (int i = 0; i < 3; i++) if (conta[i] != b[n + i]) return null;
            Convite c = new Convite();
            c.codigo = new String(b, 0, 10, StandardCharsets.US_ASCII);
            c.digital = Arrays.copyOfRange(b, 10, 42);
            c.porta = (b[42] & 255) << 8 | b[43] & 255;
            int i = 45;
            for (int k = 0; k < b[44]; k++, i += 4)
                c.lugares.add((b[i] & 255) + "." + (b[i + 1] & 255) + "." + (b[i + 2] & 255) + "." + (b[i + 3] & 255));
            int t = b[i] & 255;
            if (t > 0) c.lugares.add(new String(b, i + 1, t, StandardCharsets.US_ASCII));
            i += 1 + t;
            if (i < n) { // este computador também atende fora de casa
                int k = b[i] & 255;
                c.lugares.add(PONTE + new String(b, i + 1, k, StandardCharsets.US_ASCII) + "/" + Base64.encodeToString(Arrays.copyOfRange(b, i + 1 + k, i + 17 + k), B64));
            }
            return c;
        } catch (RuntimeException e) { // texto cortado
            return null;
        }
    }

    static Convite digitado(String endereco, String codigo) {
        Convite c = new Convite();
        c.codigo = codigo.toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        String[] p = endereco.trim().split(":");
        c.porta = 4819;
        try {
            if (p.length > 1) c.porta = Integer.parseInt(p[1].trim());
        } catch (NumberFormatException e) {
            return null;
        }
        if (p[0].trim().isEmpty() || c.codigo.length() != 10 || c.porta < 1 || c.porta > 65535) return null;
        c.lugares.add(p[0].trim());
        return c;
    }

    private static byte[] base32(String s) {
        byte[] saida = new byte[s.length() * 5 / 8];
        long acumulado = 0;
        int bits = 0, n = 0;
        for (int i = 0; i < s.length(); i++) {
            char x = s.charAt(i);
            acumulado = acumulado << 5 | (x >= 'A' ? x - 'A' : x - '2' + 26);
            bits += 5;
            if (bits >= 8 && n < saida.length) saida[n++] = (byte) (acumulado >> (bits -= 8));
        }
        return saida;
    }

    /**
     * Troca o código por uma ligação deste aparelho. Os dois lados provam que têm o
     * código. O token nasce aqui e é sempre o mesmo para o mesmo código: se a
     * resposta se perder, repetir dá no mesmo lugar, sem gastar nada.
     *
     * Devolve verdadeiro se já era este computador: aí só aprende os endereços novos
     * do convite, sem gastar o código e sem recomeçar a troca de roteiros.
     */
    static boolean parear(Context ctx, Convite c, String nome) throws Exception {
        if (conhecido(ctx, c)) {
            try {
                conversar(ctx, "TELA", "").close();
                return true;
            } catch (Cortado e) {
                // foi desligado lá: liga de novo com o código
            }
        }
        for (int vez = 1; ; vez++) {
            try {
                tentarParear(ctx, c, nome);
                return false;
            } catch (Recusado | Longe e) { // nem chegou lá: a tela guarda o link e tenta de novo
                throw e;
            } catch (IOException e) {
                if (vez == 3) throw e;
                Thread.sleep(800L * vez);
            }
        }
    }

    private static boolean conhecido(Context ctx, Convite c) {
        SharedPreferences v = cofre(ctx);
        synchronized (Ligacao.class) {
            if (c.digital == null || !v.contains("token") || !Base64.encodeToString(c.digital, B64).equals(v.getString("digital", ""))) return false;
            LinkedHashSet<String> lugares = new LinkedHashSet<>(c.lugares);
            lugares.addAll(Arrays.asList(v.getString("lugares", "").split(",")));
            lugares.remove("");
            v.edit().putString("lugares", String.join(",", lugares)).putInt("porta", c.porta).commit();
            falha = null;
            return true;
        }
    }

    private static void tentarParear(Context ctx, Convite c, String nome) throws Exception {
        byte[][] vista = new byte[1][];
        Achado x = abrir(c.lugares, c.porta, c.digital, vista, "");
        try (SSLSocket s = x.s) {
            String token = tokenPara(ctx, c.codigo, vista[0]);
            String resumo = Base64.encodeToString(sha256(token.getBytes(StandardCharsets.US_ASCII)), B64);
            escrever(s, "PAREAR " + prova(c.codigo, "celular", vista[0], resumo) + " " + Base64.encodeToString(nome.getBytes(StandardCharsets.UTF_8), B64) + " " + resumo);
            String[] p = linha(s.getInputStream()).split(" ");
            if (p[0].equals("NAO")) throw new Recusado(p.length > 1 ? p[1] : "errado");
            if (p.length != 3 || !p[0].equals("OK")) throw new IOException("resposta estranha");
            // Sem esta prova, outro aparelho na rede poderia se passar pelo computador.
            if (!MessageDigest.isEqual(p[2].getBytes(), prova(c.codigo, "painel", vista[0], resumo).getBytes())) throw new Longe("outro", null);
            LinkedHashSet<String> lugares = new LinkedHashSet<>(Arrays.asList(p[1].split(",")));
            lugares.addAll(c.lugares);
            lugares.remove("-");
            cofre(ctx).edit().clear()
                    .putString("token", token).putString("digital", Base64.encodeToString(vista[0], B64))
                    .putInt("porta", c.porta).putString("lugares", String.join(",", lugares))
                    .putString("ultimo", x.lugar).putLong("desde", System.currentTimeMillis()).commit();
            redeMudou(); // uma falha de antes não atrapalha esta ligação
        }
    }

    /** Sai de um segredo que nunca deixa este aparelho e continua depois de trocar de computador. */
    private static String tokenPara(Context ctx, String codigo, byte[] digital) throws Exception {
        SharedPreferences v = ctx.getApplicationContext().getSharedPreferences("aparelho", Context.MODE_PRIVATE);
        String segredo;
        synchronized (Ligacao.class) {
            segredo = v.getString("segredo", null);
            if (segredo == null) {
                byte[] b = new byte[32];
                new java.security.SecureRandom().nextBytes(b);
                segredo = Base64.encodeToString(b, B64);
                v.edit().putString("segredo", segredo).commit();
            }
        }
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(Base64.decode(segredo, B64), "HmacSHA256"));
        m.update(digital);
        m.update(codigo.getBytes(StandardCharsets.US_ASCII));
        return Base64.encodeToString(m.doFinal(), B64);
    }

    private static String prova(String codigo, String quem, byte[] digital, String extra) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(codigo.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
        m.update(quem.getBytes(StandardCharsets.US_ASCII));
        m.update(digital);
        m.update(extra.getBytes(StandardCharsets.US_ASCII));
        return Base64.encodeToString(m.doFinal(), B64);
    }

    // ---- conversa ----

    private static final String PONTE = "ponte=";
    private static long falhouEm;
    private static String falha;

    /** Abre uma conversa já identificada. Daqui em diante, HTTP. */
    static SSLSocket conversar(Context ctx, String pedido, String resto) throws IOException {
        SharedPreferences v = cofre(ctx);
        String token = v.getString("token", null);
        if (token == null) throw new Cortado(null);
        byte[] digital = Base64.decode(v.getString("digital", ""), B64);
        int porta = v.getInt("porta", 0);
        String ultimo = v.getString("ultimo", "");
        // Pela ponte funciona em todo lugar, então ela nunca sairia daqui: de tempos
        // em tempos, procura de novo o caminho direto.
        if (ultimo.startsWith(PONTE) && Math.abs(System.currentTimeMillis() - v.getLong("desde", 0)) > 600_000) ultimo = "";
        synchronized (Ligacao.class) { // acabou de falhar: não adianta insistir a cada arquivo da tela
            if (falha != null && System.currentTimeMillis() - falhouEm < 1500) throw new Longe(falha, null);
        }
        Achado x;
        try {
            x = abrir(Arrays.asList(v.getString("lugares", "").split(",")), porta, digital, null, ultimo);
        } catch (IOException e) {
            synchronized (Ligacao.class) {
                falhouEm = System.currentTimeMillis();
                falha = motivo(e);
            }
            throw e;
        }
        SSLSocket s = x.s;
        try {
            escrever(s, pedido + " " + token + resto);
            String r = linha(s.getInputStream());
            if (r.equals("NAO")) throw new Cortado(token);
            if (!r.startsWith("OK ")) throw new IOException("resposta estranha");
            // O computador conta onde está agora. Guarda também de onde respondeu.
            LinkedHashSet<String> lugares = new LinkedHashSet<>(Arrays.asList(r.substring(3).split(",")));
            lugares.remove("-");
            lugares.add(x.lugar);
            String novos = String.join(",", lugares);
            synchronized (Ligacao.class) {
                falha = null;
                if (token.equals(v.getString("token", null))) { // enquanto isso, pode ter sido ligado a outro
                    SharedPreferences.Editor e = v.edit();
                    if (!x.lugar.equals(ultimo)) e.putString("ultimo", x.lugar).putLong("desde", System.currentTimeMillis());
                    if (!novos.equals(v.getString("lugares", ""))) e.putString("lugares", novos);
                    e.apply();
                }
            }
            return s;
        } catch (IOException e) {
            s.close();
            throw e;
        }
    }

    static void redeMudou() {
        synchronized (Ligacao.class) { falha = null; }
    }

    /** Por onde deu certo. */
    private static final class Achado {
        final SSLSocket s;
        final String lugar;
        Achado(SSLSocket s, String lugar) { this.s = s; this.lugar = lugar; }
    }

    private static Achado ir(String lugar, int porta, byte[] digital, int prazo) throws IOException {
        if (lugar.startsWith(PONTE)) return new Achado(pelaPonte(lugar, digital), lugar);
        SSLSocket s = tentar(lugar, porta, digital, prazo);
        return new Achado(s, s.getInetAddress().getHostAddress());
    }

    /**
     * Primeiro o caminho que funcionou por último. Depois, todos os endereços de
     * casa ao mesmo tempo, e a ponte se nenhum responder logo.
     */
    private static Achado abrir(List<String> lugares, int porta, byte[] digital, byte[][] vista, String ultimo) throws IOException {
        if (!ultimo.isEmpty()) {
            try {
                return ir(ultimo, porta, digital, 1500);
            } catch (IOException e) {
                // mudou de rede: procura nos outros
            }
        }
        CompletionService<Achado> fila = new ExecutorCompletionService<>(FIOS);
        List<String> pontes = new ArrayList<>();
        int faltam = 0;
        for (String l : lugares) {
            if (l.startsWith(PONTE)) pontes.add(l);
            else if (!l.isEmpty()) {
                faltam++;
                fila.submit(() -> ir(l, porta, digital, 4000));
            }
        }
        boolean temPonte = !pontes.isEmpty();
        long naPonte = System.nanoTime() + 700_000_000L;
        IOException erro = null;
        while (true) {
            if (!pontes.isEmpty() && (faltam == 0 || System.nanoTime() >= naPonte)) {
                for (String l : pontes) {
                    faltam++;
                    fila.submit(() -> ir(l, porta, digital, 0));
                }
                pontes.clear();
            }
            if (faltam == 0) throw erro != null ? erro : new Longe("longe", null);
            try {
                java.util.concurrent.Future<Achado> f = pontes.isEmpty() ? fila.take()
                        : fila.poll(Math.max(1, naPonte - System.nanoTime()), java.util.concurrent.TimeUnit.NANOSECONDS);
                if (f == null) continue;
                faltam--;
                Achado x = f.get();
                final int sobram = faltam;
                if (sobram > 0) FIOS.execute(() -> { // fecha quem chegar depois
                    for (int k = 0; k < sobram; k++) try { fila.take().get().s.close(); } catch (Exception e) { /* não abriu */ }
                });
                if (vista != null) vista[0] = sha256(x.s.getSession().getPeerCertificates()[0].getEncoded());
                return x;
            } catch (java.util.concurrent.ExecutionException e) {
                // Com ponte, é ela que sabe se o computador está no ar. Na rua, o mesmo
                // número de casa pode ser de outro aparelho qualquer.
                Throwable t = e.getCause();
                boolean daPonte = t instanceof Longe && ((Longe) t).motivo.startsWith("ponte");
                if (t instanceof IOException && (daPonte || erro == null || !temPonte && t instanceof Longe)) erro = (IOException) t;
            } catch (InterruptedException | CertificateException e) {
                throw new IOException(e);
            }
        }
    }

    /** A ponte só costura as pontas: a cifra e a conferência do painel são as mesmas de casa. */
    private static SSLSocket pelaPonte(String lugar, byte[] digital) throws IOException {
        int barra = lugar.lastIndexOf('/'), dois = lugar.lastIndexOf(':', barra);
        Socket cru = new Socket();
        try {
            String r;
            try {
                cru.connect(new InetSocketAddress(lugar.substring(PONTE.length(), dois), Integer.parseInt(lugar.substring(dois + 1, barra))), 8000);
                cru.setTcpNoDelay(true);
                cru.setSoTimeout(12_000);
                escrever(cru, "CELULAR " + lugar.substring(barra + 1));
                r = linha(cru.getInputStream());
            } catch (IOException | RuntimeException e) {
                throw new Longe("ponte-longe", e);
            }
            if (!r.equals("OK")) throw new Longe("ponte-fora", null);
            return cifrar(cru, "computador", 1, digital);
        } catch (IOException | RuntimeException e) {
            cru.close();
            throw e;
        }
    }

    private static SSLSocket tentar(String lugar, int porta, byte[] digital, int prazo) throws IOException {
        Socket cru = new Socket();
        try {
            cru.connect(new InetSocketAddress(lugar, porta), prazo);
            cru.setTcpNoDelay(true);
            return cifrar(cru, lugar, porta, digital);
        } catch (java.net.ConnectException e) {
            cru.close();
            // "refused": o computador está lá, sem ninguém nesta porta.
            throw new Longe(String.valueOf(e.getMessage()).contains("refused") ? "fechado" : "longe", e);
        } catch (IOException | RuntimeException e) {
            cru.close();
            throw e;
        }
    }

    private static SSLSocket cifrar(Socket cru, String lugar, int porta, byte[] digital) throws IOException {
        cru.setKeepAlive(true);
        cru.setSoTimeout(12_000);
        try {
            SSLContext x = SSLContext.getInstance("TLS");
            x.init(null, new TrustManager[] {new SoEste(digital)}, null);
            SSLSocket s = (SSLSocket) x.getSocketFactory().createSocket(cru, lugar, porta, true);
            s.startHandshake();
            return s;
        } catch (java.security.GeneralSecurityException e) {
            throw new IOException(e);
        } catch (javax.net.ssl.SSLException e) {
            for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof CertificateException) throw new Longe("outro", e);
            throw e;
        }
    }

    /**
     * Aceita só o certificado cuja digital veio no convite. No código digitado a
     * digital ainda é desconhecida: quem garante, ali, é a prova dentro de parear.
     */
    private static final class SoEste implements X509TrustManager {
        final byte[] digital;
        SoEste(byte[] d) { digital = d; }
        public void checkClientTrusted(X509Certificate[] c, String a) throws CertificateException { throw new CertificateException(); }
        public void checkServerTrusted(X509Certificate[] c, String a) throws CertificateException {
            if (digital != null && !MessageDigest.isEqual(digital, sha256(c[0].getEncoded()))) throw new CertificateException("outro painel");
        }
        public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void escrever(Socket s, String l) throws IOException {
        s.getOutputStream().write((l + "\n").getBytes(StandardCharsets.UTF_8));
        s.getOutputStream().flush();
    }

    /** Uma linha, sem ler nada além dela: o que vem depois é de outro. */
    static String linha(InputStream e) throws IOException {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        for (int x; (x = e.read()) != '\n';) {
            if (x < 0 || b.size() > 16000) throw new IOException("conversa cortada");
            b.write(x);
        }
        return b.toString("UTF-8");
    }
}
