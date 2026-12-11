package org.geomaker.solo;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Trabalho agendado pelo sistema (com internet): envia as análises pendentes. */
public class ServicoColeta extends JobService {
    @Override
    public boolean onStartJob(JobParameters p) {
        new Thread(() -> jobFinished(p, !Coleta.enviarPendentes(getApplicationContext())), "geomaker-coleta").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        return true;  // interrompido (perdeu a rede): tenta de novo depois
    }
}
