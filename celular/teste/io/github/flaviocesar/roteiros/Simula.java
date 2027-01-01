package io.github.flaviocesar.roteiros;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.CompletableFuture;

/**
 * O código de rede do aplicativo, o de verdade, sem Android. Lê ordens na entrada
 * e responde uma linha para cada. Com "@número " na frente, não espera a anterior
 * terminar. O resto do aparelho é de mentira (falso/).
 */
public final class Simula {
    static final Context c = new Context();
    static final Canal dados = new Canal(c, 20_000), espera = new Canal(c, 40_000), audio = new Canal(c, 60_000);

    public static void main(String[] a) throws Exception {
        PrintStream diz = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8");
        BufferedReader e = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String l; (l = e.readLine()) != null;) {
            if (!l.startsWith("@")) { diz.println(fazer(l)); continue; }
            int i = l.indexOf(' ');
            String vez = l.substring(0, i), ordem = l.substring(i + 1);
            Ligacao.FIOS.execute(() -> { String r = fazer(ordem); synchronized (diz) { diz.println(vez + " " + r); } });
        }
        System.exit(0);
    }

    static String fazer(String l) {
        SharedPreferences v = c.getSharedPreferences("ligacao", 0);
        String[] p = l.split(" ", 5);
        String r;
        try {
            switch (p[0]) {
                case "parear": {
                    Ligacao.Convite x = Ligacao.lerConvite(l.substring(7));
                    if (x == null) { r = "codigo"; break; }
                    r = Ligacao.parear(c, x, "Celular de teste") ? "mesmo" : "ligado";
                    break;
                }
                case "nome": r = Ligacao.nome(c); break;
                case "caminho": r = v.getString("ultimo", "").startsWith("ponte=") ? "ponte" : "casa"; break;
                case "rede": Ligacao.redeMudou(); dados.largar(); espera.largar(); audio.largar(); r = "ok"; break;
                case "esquecer": Ligacao.esquecer(c); dados.largar(); espera.largar(); audio.largar(); r = "ok"; break;
                case "antigo": // o que o aplicativo 0.1.3 deixou guardado: token digital porta lugares
                    v.edit().clear().putString("token", p[1]).putString("digital", p[2]).putInt("porta", Integer.parseInt(p[3])).putString("lugares", p[4]).putString("ultimo", p[4].split(",")[0]).commit();
                    r = "ok";
                    break;
                case "so-casa": // só conhece o endereço de casa, como quem se ligou antes da ponte
                    v.edit().putString("lugares", v.getString("lugares", "").replaceAll(",?ponte=[^,]*", "")).putString("ultimo", "192.0.2.1").commit();
                    dados.largar(); espera.largar(); audio.largar();
                    r = "ok";
                    break;
                case "caminho-velho": // o roteador trocou o número do computador
                    v.edit().putString("ultimo", "192.0.2.1").putString("lugares", "192.0.2.1," + v.getString("lugares", "")).commit();
                    dados.largar();
                    r = "ok";
                    break;
                default: { // canal GET rota | canal PUT rota corpo-em-base64
                    CompletableFuture<Canal.Resposta> f = new CompletableFuture<>();
                    byte[] corpo = p.length > 3 ? Base64.getDecoder().decode(p[3]) : new byte[0];
                    (p[0].equals("espera") ? espera : p[0].equals("audio") ? audio : dados).pedir(p[1], p[2], corpo, (x, erro) -> { if (erro != null) f.completeExceptionally(erro); else f.complete(x); });
                    Canal.Resposta x = f.get();
                    r = x.estado + " " + x.total + " " + Base64.getEncoder().encodeToString(x.corpo);
                }
            }
        } catch (Exception x) {
            Throwable t = x instanceof java.util.concurrent.ExecutionException ? x.getCause() : x;
            r = "ERRO " + (t instanceof Ligacao.Cortado ? Ligacao.cortouMesmo(c, (Ligacao.Cortado) t) ? "cortado" : "velho" : Ligacao.motivo(t)) + " " + t;
        }
        return r.replaceAll("[\r\n]+", " ");
    }
}
