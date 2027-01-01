package io.github.flaviocesar.roteiros;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Mantém a gravação viva com a tela apagada ou outro aplicativo na frente. Quem grava é o Microfone. */
public final class Gravando extends Service {
    @Override public int onStartCommand(Intent i, int f, int id) {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("gravando", getString(R.string.gravando), NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, "gravando")
                .setSmallIcon(R.drawable.microfone)
                .setContentTitle(getString(R.string.gravando))
                .setContentText(getString(R.string.toque_para_voltar))
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Tela.class), PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= 30) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(1, n);
        return START_NOT_STICKY;
    }
    @Override public IBinder onBind(Intent i) { return null; }
}
