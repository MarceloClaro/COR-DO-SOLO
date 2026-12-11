package org.geomaker.solo;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Despertador das 12 h e religamento do aparelho: agenda o envio e o despertador do dia seguinte. */
public class ReceptorColeta extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        try {
            String acao = i == null ? null : i.getAction();
            Coleta.agendar(c);
            if (Coleta.ACAO_ALARME.equals(acao) || Coleta.devoEnviar(c)) {
                if (Coleta.autorizado(c)) Coleta.agendarTrabalho(c);
            }
        } catch (RuntimeException e) {
            // em segundo plano não há a quem avisar: tenta de novo na próxima abertura do app
        }
    }
}
