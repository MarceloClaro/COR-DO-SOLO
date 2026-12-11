package org.geomaker.solo;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Banco local (SQLite) com todas as análises, já classificadas: classe e ordem do SiBCS,
 * bioma, rótulo de referência e prioridade de laboratório. O JSON completo de cada análise
 * (gerado por web/coleta.js) fica na coluna "json"; "estado" controla o envio diário.
 */
final class BancoColeta extends SQLiteOpenHelper {

    static final int PENDENTE = 0;
    static final int ENVIADO = 1;
    static final int EXPORTADO = 2;

    BancoColeta(Context c) {
        super(c.getApplicationContext(), "coleta.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE analises (id TEXT PRIMARY KEY, criado_em TEXT, origem TEXT, classe TEXT, ordem TEXT, "
                + "bioma TEXT, classe_ref TEXT, confirmado INTEGER, prioridade TEXT, json TEXT NOT NULL, "
                + "estado INTEGER NOT NULL DEFAULT 0, enviado_em TEXT)");
        db.execSQL("CREATE INDEX analises_estado ON analises(estado)");
        db.execSQL("CREATE INDEX analises_classe ON analises(classe)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int de, int para) {
        // esquema 1: nada a migrar
    }

    /** Guarda uma análise; a mesma análise (mesmo id) não é duplicada. */
    boolean registrar(String json) {
        try {
            JSONObject o = new JSONObject(json);
            JSONObject cl = o.optJSONObject("classificacao");
            JSONObject rot = o.optJSONObject("rotulo");
            JSONObject pr = o.optJSONObject("prioridade_lab");
            ContentValues v = new ContentValues();
            v.put("id", o.getString("id"));
            v.put("criado_em", o.optString("criado_em"));
            v.put("origem", o.optString("origem"));
            v.put("classe", cl == null ? null : cl.optString("classe"));
            v.put("ordem", cl == null ? null : cl.optString("ordem"));
            v.put("bioma", cl == null ? null : cl.optString("bioma"));
            v.put("classe_ref", rot == null || rot.isNull("classe_ref") ? null : rot.optString("classe_ref"));
            v.put("confirmado", rot != null && rot.optBoolean("confirmado") ? 1 : 0);
            v.put("prioridade", pr == null ? null : pr.optString("nivel"));
            v.put("json", json);
            v.put("estado", PENDENTE);
            return getWritableDatabase().insertWithOnConflict("analises", null, v, SQLiteDatabase.CONFLICT_IGNORE) != -1;
        } catch (JSONException e) {
            return false;
        }
    }

    /** Análises ainda não enviadas, mais antigas primeiro: [id, json]. */
    List<String[]> pendentes(int limite) {
        List<String[]> l = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT id, json FROM analises WHERE estado = ? ORDER BY criado_em LIMIT ?",
                new String[]{String.valueOf(PENDENTE), String.valueOf(limite)})) {
            while (c.moveToNext()) l.add(new String[]{c.getString(0), c.getString(1)});
        }
        return l;
    }

    void marcar(List<String> ids, int estado, String quando) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (String id : ids) {
                ContentValues v = new ContentValues();
                v.put("estado", estado);
                v.put("enviado_em", quando);
                db.update("analises", v, "id = ?", new String[]{id});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    int contar(String onde) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM analises" + (onde == null ? "" : " WHERE " + onde), null)) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }
}
