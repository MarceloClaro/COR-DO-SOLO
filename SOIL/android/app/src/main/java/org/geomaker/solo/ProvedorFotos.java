package org.geomaker.solo;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Provedor mínimo (sem dependências) que entrega à câmera um arquivo temporário
 * em cache/fotos, para a foto voltar em resolução cheia.
 */
public class ProvedorFotos extends ContentProvider {

    static final String AUTORIDADE = "org.geomaker.solo.fotos";

    static File pasta(Context c) {
        File d = new File(c.getCacheDir(), "fotos");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    /** Apaga fotos de sessões anteriores (ficam só no cache do app). */
    static void limpar(Context c) {
        File[] fotos = pasta(c).listFiles();
        if (fotos == null) return;
        for (File f : fotos) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    static Uri uriPara(File f) {
        return new Uri.Builder().scheme("content").authority(AUTORIDADE).appendPath(f.getName()).build();
    }

    private File arquivo(Uri uri) throws FileNotFoundException {
        String nome = uri.getLastPathSegment();
        if (nome == null || nome.contains("/") || nome.contains("..")) throw new FileNotFoundException(String.valueOf(uri));
        return new File(pasta(getContext()), nome);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String modo) throws FileNotFoundException {
        return ParcelFileDescriptor.open(arquivo(uri), ParcelFileDescriptor.parseMode(modo));
    }

    @Override
    public Cursor query(Uri uri, String[] projecao, String selecao, String[] args, String ordem) {
        File f;
        try {
            f = arquivo(uri);
        } catch (FileNotFoundException e) {
            return null;
        }
        String[] colunas = projecao != null ? projecao
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        Object[] linha = new Object[colunas.length];
        for (int i = 0; i < colunas.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(colunas[i])) linha[i] = f.getName();
            else if (OpenableColumns.SIZE.equals(colunas[i])) linha[i] = f.length();
        }
        MatrixCursor c = new MatrixCursor(colunas, 1);
        c.addRow(linha);
        return c;
    }

    @Override
    public Uri insert(Uri uri, ContentValues valores) {
        throw new UnsupportedOperationException("somente leitura/gravação de arquivo");
    }

    @Override
    public int update(Uri uri, ContentValues valores, String selecao, String[] args) {
        return 0;
    }

    @Override
    public int delete(Uri uri, String selecao, String[] args) {
        try {
            return arquivo(uri).delete() ? 1 : 0;
        } catch (FileNotFoundException e) {
            return 0;
        }
    }
}
