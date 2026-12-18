package org.geomaker.solo;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * Downloads das condições meteorológicas na coleta (web/meteorologia.js, GeoMeteo) feitos pela ponte nativa:
 * imagem do GOES-19 (NOAA) e do CPTEC/INPE, estações e avisos do INMET e Monitor de Secas da ANA. Na 1.7.0, o
 * dossiê de crédito rural usa a mesma ponte para o clima mensal da NASA POWER e para a lista do MMA/INPE pelo CAR
 * (TerraBrasilis), que não mandam CORS para a página.
 * Só os hosts públicos abaixo (iguais a GeoMeteo.HOSTS), só HTTPS, sem seguir redirecionamento para fora da lista
 * e com o nome do app no User-Agent. Só as coordenadas, a data e, nos dados das estações, o token do próprio
 * engenheiro saem do aparelho; nada disso vai para log.
 * Autor: Prof. Marcelo Claro.
 */
final class Meteo {
    static final java.util.Set<String> HOSTS = new java.util.HashSet<>(java.util.Arrays.asList(
            "s3.amazonaws.com", "satelite.cptec.inpe.br", "apitempo.inmet.gov.br", "apiprevmet3.inmet.gov.br",
            "apimsbr.ana.gov.br", "ana-monitor-secas-files.s3.sa-east-1.amazonaws.com", "portal.inmet.gov.br",
            "power.larc.nasa.gov", "terrabrasilis.dpi.inpe.br"));
    /* A imagem do CPTEC tem 1 a 3 MB; os ZIPs do Monitor e dos dados históricos do INMET são lidos por faixas
     * (índice e as entradas pedidas), nunca inteiros. */
    static final int LIMITE_BYTES = 24 * 1024 * 1024;
    static final int MAX_REDIRECIONAMENTOS = 3;
    static final ExecutorService FILA = Executors.newFixedThreadPool(4);

    private Meteo() {
    }

    static final class Resposta {
        final int status;
        final byte[] bytes;

        Resposta(int status, byte[] bytes) {
            this.status = status;
            this.bytes = bytes;
        }
    }

    static String agente(String versao) {
        return "GeoMakerSolo/" + versao + " (Android; +https://github.com/MarceloClaro/COR-DO-SOLO)";
    }

    static boolean permitido(String url) {
        try {
            URL u = new URL(url);
            return "https".equals(u.getProtocol()) && u.getHost() != null && HOSTS.contains(u.getHost().toLowerCase(Locale.ROOT))
                    && (u.getPort() == -1 || u.getPort() == 443);
        } catch (IOException e) {
            return false;
        }
    }

    /** GET com faixa opcional ("bytes=a-b" ou "bytes=-n"); segue redirecionamento só para host permitido. */
    static Resposta baixar(String url, String faixa, String agente) throws IOException {
        String destino = url;
        for (int i = 0; i <= MAX_REDIRECIONAMENTOS; i++) {
            if (!permitido(destino)) throw new IOException("endereço não permitido");
            HttpURLConnection h = (HttpURLConnection) new URL(destino).openConnection();
            try {
                h.setInstanceFollowRedirects(false);
                h.setConnectTimeout(20000);
                h.setReadTimeout(45000);
                h.setUseCaches(false);
                h.setRequestProperty("User-Agent", agente);
                h.setRequestProperty("Accept-Encoding", "identity");
                if (faixa != null && faixa.matches("bytes=\\d*-\\d*")) h.setRequestProperty("Range", faixa);
                int status = h.getResponseCode();
                if (status >= 300 && status < 400 && h.getHeaderField("Location") != null) {
                    destino = new URL(new URL(destino), h.getHeaderField("Location")).toString();
                    continue;
                }
                InputStream in = status >= 400 ? h.getErrorStream() : h.getInputStream();
                return new Resposta(status, in == null ? new byte[0] : ler(in));
            } finally {
                h.disconnect();
            }
        }
        throw new IOException("redirecionamentos demais");
    }

    private static byte[] ler(InputStream in) throws IOException {
        try (InputStream entrada = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = entrada.read(buf)) > 0) {
                if (out.size() + n > LIMITE_BYTES) throw new IOException("resposta grande demais");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    /** Deflate cru (entradas do ZIP do Monitor de Secas), para WebViews sem DecompressionStream. */
    static byte[] inflar(byte[] dados) throws DataFormatException {
        Inflater inf = new Inflater(true);
        try {
            inf.setInput(dados);
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(1024, dados.length * 4));
            byte[] buf = new byte[65536];
            while (!inf.finished()) {
                int n = inf.inflate(buf);
                if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break;
                if (out.size() + n > LIMITE_BYTES) throw new DataFormatException("entrada grande demais");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally {
            inf.end();
        }
    }
}
