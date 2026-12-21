package io.github.jofr.capacitor.mediasessionplugin;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.os.Binder;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.media.session.MediaButtonReceiver;
import androidx.media.app.NotificationCompat.MediaStyle;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

// ═══════════════════════════════════════════════════════════
// 🔧 VERSIÓN PARCHETEADA (WinTrack r16) — dos bugs upstream:
//
// 1) ForegroundServiceDidNotStartInTimeException (issue #24):
//    el original llama startForeground() recién en
//    connectAndInitialize(), que corre DESPUÉS del bind. Si el
//    bind tarda (o el plugin aún no mandó metadata), Android da
//    5 segundos desde startForegroundService() y si no vio
//    startForeground() MATA la app (RemoteServiceException).
//    FIX: onCreate() llama startForeground() INMEDIATAMENTE con
//    una notificación mínima; la rica se arma después igual.
//
// 2) NPEs de actualización (issues #14/#19 + PR #22 upstream):
//    update() y onStartCommand() tocan campos null antes de la
//    conexión (mediaSession, playbackStateBuilder,
//    notificationManager…). FIX: guards en todos lados.
// ═══════════════════════════════════════════════════════════

public class MediaSessionService extends Service {
    private static final String TAG = "MediaSessionService";

    private MediaSessionCompat mediaSession;
    private PlaybackStateCompat.Builder playbackStateBuilder;
    private MediaMetadataCompat.Builder mediaMetadataBuilder;
    private NotificationManager notificationManager;
    private NotificationCompat.Builder notificationBuilder;
    private MediaStyle notificationStyle;
    private final Map<String, NotificationCompat.Action> notificationActions = new HashMap<>();
    private final Map<String, Long> playbackStateActions = new HashMap<>();
    private final String[] possibleActions = {"previoustrack", "seekbackward", "play", "pause", "seekforward", "nexttrack", "seekto", "stop"};
    final Set<String> possibleCompactViewActions = new HashSet<>(Arrays.asList("previoustrack", "play", "pause", "nexttrack", "stop"));
    private static final int NOTIFICATION_ID = 1;
    private static final String CHANNEL_ID = "playback";

    private int playbackState = PlaybackStateCompat.STATE_NONE;
    private String title = "";
    private String artist = "";
    private String album = "";
    private Bitmap artwork = null;
    private long duration = 0;
    private long position = 0;
    private float playbackSpeed = 1.0F;

    private boolean possibleActionsUpdate = true;
    private boolean playbackStateUpdate = false;
    private boolean mediaMetadataUpdate = false;
    private boolean notificationUpdate = false;

    // 🫧 r19 — BURBUJA FLOTANTE (mecanismo PowerTrack v1.0.8): la
    // bolita ♪ verde que flota SOBRE otras apps mientras suena,
    // arrastrable, al tocarla abre WinTrack. Requiere el permiso
    // especial «Mostrar sobre otras apps» (SYSTEM_ALERT_WINDOW).
    private View burbuja = null;
    private int burbujaX = -1;
    private int burbujaY = -1;
    private boolean burbujaDeseada = false;

    private MediaSessionPlugin plugin;
    private MediaSessionCallback callback;

    private final IBinder binder = new LocalBinder();

    public final class LocalBinder extends Binder {
        MediaSessionService getService() {
            return MediaSessionService.this;
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return binder;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        this.destroy();
        return super.onUnbind(intent);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        // 🔧 FIX #24: startForeground INMEDIATO con lo mínimo — Android
        // da ~5s desde startForegroundService(); si no vio startForeground()
        // a tiempo, mata la app con RemoteServiceException. El original
        // lo llamaba recién al conectar (bind asíncrono) — acá ya
        // cumplimos el contrato ANTES de cualquier otra cosa.
        try {
            notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
                notificationManager.createNotificationChannel(channel);
            }
            NotificationCompat.Builder min = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.ic_media_play)
                    .setContentTitle("WinTrack")
                    .setContentText("Preparando…")
                    .setOngoing(true)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, min.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, min.build());
            }
        } catch (Exception e) {
            // nunca dejar que el arranque del servicio tumba la app
            Log.w(TAG, "startForeground mínimo falló (el sistema decidirá): " + e);
        }
    }

    public void connectAndInitialize(MediaSessionPlugin plugin, Intent intent) {
        this.plugin = plugin;

        mediaSession = new MediaSessionCompat(this, "WebViewMediaSession");
        mediaSession.setCallback(new MediaSessionCallback(plugin));
        mediaSession.setActive(true);

        playbackStateBuilder = new PlaybackStateCompat.Builder()
                .setActions(PlaybackStateCompat.ACTION_PLAY)
                .setState(PlaybackStateCompat.STATE_PAUSED, position, playbackSpeed);
        mediaSession.setPlaybackState(playbackStateBuilder.build());

        mediaMetadataBuilder = new MediaMetadataCompat.Builder()
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
        mediaSession.setMetadata(mediaMetadataBuilder.build());

        if (notificationManager == null) {
            notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
            notificationManager.createNotificationChannel(channel);
        }

        notificationStyle = new MediaStyle().setMediaSession(mediaSession.getSessionToken());
        notificationBuilder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setStyle(notificationStyle)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(PendingIntent.getActivity(getApplicationContext(), 0, intent, PendingIntent.FLAG_IMMUTABLE))
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        notificationActions.put("play", new NotificationCompat.Action(
                android.R.drawable.ic_media_play, "Play", MediaButtonReceiver.buildMediaButtonPendingIntent(this, (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PLAY))
        ));
        notificationActions.put("pause", new NotificationCompat.Action(
                android.R.drawable.ic_media_pause, "Pause", MediaButtonReceiver.buildMediaButtonPendingIntent(this, (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PAUSE))
        ));
        notificationActions.put("seekbackward", new NotificationCompat.Action(
                android.R.drawable.ic_media_rew, "Rebobinar", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_REWIND)
        ));
        notificationActions.put("seekforward", new NotificationCompat.Action(
                android.R.drawable.ic_media_ff, "Adelantar", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_FAST_FORWARD)
        ));
        notificationActions.put("previoustrack", new NotificationCompat.Action(
                android.R.drawable.ic_media_previous, "Anterior", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS)
        ));
        notificationActions.put("nexttrack", new NotificationCompat.Action(
                android.R.drawable.ic_media_next, "Siguiente", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT)
        ));
        notificationActions.put("stop", new NotificationCompat.Action(
                android.R.drawable.ic_delete, "Stop", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_STOP)
        ));

        playbackStateActions.put("previoustrack", PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS);
        playbackStateActions.put("seekbackward", PlaybackStateCompat.ACTION_REWIND);
        playbackStateActions.put("play", (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PLAY));
        playbackStateActions.put("pause", (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PAUSE));
        playbackStateActions.put("seekforward", PlaybackStateCompat.ACTION_FAST_FORWARD);
        playbackStateActions.put("nexttrack", PlaybackStateCompat.ACTION_SKIP_TO_NEXT);
        playbackStateActions.put("seekto", PlaybackStateCompat.ACTION_SEEK_TO);
        playbackStateActions.put("stop", PlaybackStateCompat.ACTION_STOP);

        // arrancar con TODO marcado → el primer update() arma la real
        possibleActionsUpdate = true;
        playbackStateUpdate = true;
        mediaMetadataUpdate = true;
        notificationUpdate = true;
        update();
    }

    public void destroy() {
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
            }
        } catch (Exception e) {
            Log.w(TAG, "release mediaSession: " + e);
        }
        mediaSession = null;
        // 🫧 r19: jamás dejar la burbujita huérfana por ahí
        ocultarBurbuja();
        stopForeground(true);
        stopSelf();
    }

    // ═════════════════════════════════════════════════════════
    // 🫧 r19 — BURBUJA FLOTANTE SOBRE OTRAS APPS (port del
    // mecanismo de PowerTrack v1.0.8, probado en su teléfono):
    // bolita ♪ verde Winamp con TYPE_APPLICATION_OVERLAY, se
    // arrastra con el dedo, tap corto → abre WinTrack. Solo con
    // el permiso «Mostrar sobre otras apps» concedido; sin él,
    // todo sigue funcionando igual (solo no hay bolita).
    // ═════════════════════════════════════════════════════════

    /** ¿Tiene el permiso «Mostrar sobre otras apps»? */
    public boolean permisoEncima() {
        if (Build.VERSION.SDK_INT < 23) return true;
        try {
            return Settings.canDrawOverlays(this);
        } catch (Throwable t) {
            return false;
        }
    }

    /** Muestra la burbujita (si el permiso está concedido). */
    private void mostrarBurbuja() {
        if (burbuja != null) return;
        if (Build.VERSION.SDK_INT < 26) return;
        if (!permisoEncima()) return;
        try {
            final WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm == null) return;
            final android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            final float dens = dm.density;
            final int lado = Math.round(46f * dens);
            final TextView tv = new TextView(this);
            tv.setText("♪");
            tv.setTextColor(0xFF06120A);
            tv.setTextSize(20);
            tv.setTypeface(Typeface.DEFAULT_BOLD);
            tv.setGravity(Gravity.CENTER);
            GradientDrawable fondo = new GradientDrawable();
            fondo.setShape(GradientDrawable.OVAL);
            fondo.setColor(0xFF9EF01A); // verde Winamp de WinTrack
            fondo.setStroke(Math.round(2f * dens), 0x9906120A);
            tv.setBackground(fondo);
            final WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                lado, lado,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            if (burbujaX < 0 || burbujaY < 0) {
                burbujaX = Math.max(0, dm.widthPixels - lado - Math.round(16f * dens));
                burbujaY = Math.round(90f * dens);
            }
            lp.x = burbujaX;
            lp.y = burbujaY;
            tv.setOnTouchListener(new View.OnTouchListener() {
                private float x0 = 0f, y0 = 0f;
                private int px0 = 0, py0 = 0;
                private boolean movido = false;
                private long t0 = 0L;
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            x0 = ev.getRawX();
                            y0 = ev.getRawY();
                            px0 = lp.x;
                            py0 = lp.y;
                            movido = false;
                            t0 = SystemClock.uptimeMillis();
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            float dx = ev.getRawX() - x0;
                            float dy = ev.getRawY() - y0;
                            if (Math.abs(dx) > 8f || Math.abs(dy) > 8f) movido = true;
                            lp.x = px0 + (int) dx;
                            lp.y = py0 + (int) dy;
                            try { wm.updateViewLayout(tv, lp); } catch (Throwable ignored) { }
                            return true;
                        case MotionEvent.ACTION_UP:
                            burbujaX = lp.x;
                            burbujaY = lp.y;
                            if (!movido && (SystemClock.uptimeMillis() - t0) < 500L) abrirApp();
                            return true;
                        default:
                            return false;
                    }
                }
            });
            wm.addView(tv, lp);
            burbuja = tv;
        } catch (Throwable t) {
            // sin permiso o WindowManager caprichoso: la música
            // suena igual, solo no hay burbujita — nunca tumbar la app
            burbuja = null;
            Log.w(TAG, "mostrarBurbuja (ignorada): " + t);
        }
    }

    /** Esconde la burbujita. */
    private void ocultarBurbuja() {
        if (burbuja == null) return;
        try {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm != null) wm.removeView(burbuja);
        } catch (Throwable ignored) { }
        burbuja = null;
    }

    /** Tap corto en la burbujita → abre WinTrack. */
    private void abrirApp() {
        try {
            Intent abrir = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (abrir != null) {
                abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(abrir);
            }
        } catch (Throwable ignored) { }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // 🔧 guard: el original pasaba mediaSession null al MediaButtonReceiver
        if (mediaSession != null && intent != null) {
            try {
                MediaButtonReceiver.handleIntent(mediaSession, intent);
            } catch (Exception e) {
                Log.w(TAG, "onStartCommand: " + e);
            }
        }
        return START_STICKY;
    }

    public void setPlaybackState(int playbackState) {
        if (this.playbackState != playbackState) {
            this.playbackState = playbackState;
            playbackStateUpdate = true;
            possibleActionsUpdate = true;
            // 🫧 r19: mientras SUENA, la burbujita flota sobre las
            // demás apps; al pausar/detener se esconde.
            if (playbackState == PlaybackStateCompat.STATE_PLAYING) {
                this.burbujaDeseada = true;
                mostrarBurbuja();
            } else {
                this.burbujaDeseada = false;
                ocultarBurbuja();
            }
        }
    }

    public void setTitle(String title)  {
        if (!this.title.equals(title)) {
            this.title = title;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setArtist(String artist) {
        if (!this.artist.equals(artist)) {
            this.artist = artist;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setAlbum(String album) {
        if (!this.album.equals(album)) {
            this.album = album;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setArtwork(Bitmap artwork) {
        this.artwork = artwork;
        mediaMetadataUpdate = true;
        notificationUpdate = true;
    }

    public void setDuration(long duration) {
        if (this.duration != duration) {
            this.duration = duration;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setPosition(long position) {
        if (this.position != position) {
            this.position = position;
            playbackStateUpdate = true;
        }
    }

    public void setPlaybackSpeed(float playbackSpeed) {
        if (this.playbackSpeed != playbackSpeed) {
            this.playbackSpeed = playbackSpeed;
            playbackStateUpdate = true;
        }
    }

    @SuppressLint("RestrictedApi")
    public void update() {
        if (possibleActionsUpdate) {
            if (notificationBuilder != null) {
                notificationBuilder.mActions.clear();
            }

            long activePlaybackStateActions = 0;
            int[] activeCompactViewActionIndices = new int[3];

            int notificationActionIndex = 0;
            int compactNotificationActionIndicesIndex = 0;
            for (String actionName : possibleActions) {
                if (plugin != null && plugin.hasActionHandler(actionName)) {
                    if (actionName.equals("play") && playbackState != PlaybackStateCompat.STATE_PAUSED) {
                        continue;
                    }
                    if (actionName.equals("pause") && playbackState != PlaybackStateCompat.STATE_PLAYING) {
                        continue;
                    }

                    if (playbackStateActions.containsKey(actionName)) {
                        activePlaybackStateActions = activePlaybackStateActions | playbackStateActions.get(actionName);
                    }

                    if (notificationActions.containsKey(actionName) && notificationBuilder != null) {
                        notificationBuilder.addAction(notificationActions.get(actionName));
                        if (possibleCompactViewActions.contains(actionName) && compactNotificationActionIndicesIndex < 3) {
                            activeCompactViewActionIndices[compactNotificationActionIndicesIndex] = notificationActionIndex;
                            compactNotificationActionIndicesIndex++;
                        }
                        notificationActionIndex++;
                    }
                }
            }

            if (playbackStateBuilder != null) {
                playbackStateBuilder.setActions(activePlaybackStateActions);
            }
            if (notificationStyle != null) {
                if (compactNotificationActionIndicesIndex > 0) {
                    notificationStyle.setShowActionsInCompactView(Arrays.copyOfRange(activeCompactViewActionIndices, 0, compactNotificationActionIndicesIndex));
                } else {
                    notificationStyle.setShowActionsInCompactView();
                }
            }

            possibleActionsUpdate = false;
            playbackStateUpdate = true;
            notificationUpdate = true;
        }

        if (playbackStateUpdate && playbackStateBuilder != null && mediaSession != null) {
            playbackStateBuilder.setState(this.playbackState, this.position, this.playbackSpeed);
            mediaSession.setPlaybackState(playbackStateBuilder.build());
            playbackStateUpdate = false;
        }

        if (mediaMetadataUpdate && mediaMetadataBuilder != null && mediaSession != null) {
            mediaMetadataBuilder
                    .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                    .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
                    .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork)
                    .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
            mediaSession.setMetadata(mediaMetadataBuilder.build());
            mediaMetadataUpdate = false;
        }

        if (notificationUpdate && notificationBuilder != null && notificationManager != null) {
            notificationBuilder
                    .setContentTitle(title)
                    .setContentText(artist + " - " + album)
                    .setLargeIcon(artwork)
                    .setOngoing(playbackState == PlaybackStateCompat.STATE_PLAYING);
            try {
                // 🔧 r18: publicar como FOREGROUND (no notify) — las
                // notificaciones del servicio en primer plano de tipo
                // mediaPlayback están EXENTAS del permiso de Android 13+
                // y nunca quedan tapadas; además así el sistema siempre
                // muestra los controles de medios del MediaStyle.
                if (Build.VERSION.SDK_INT >= 29) {
                    startForeground(NOTIFICATION_ID, notificationBuilder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notificationBuilder.build());
                }
            } catch (Exception e) {
                // si ya no estamos en foreground (usuario pausó y el
                // sistema nos bajó), publicar normal como respaldo
                try {
                    notificationManager.notify(NOTIFICATION_ID, notificationBuilder.build());
                } catch (Exception e2) {
                    Log.w(TAG, "notify respaldo: " + e2);
                }
            }
            notificationUpdate = false;
        }
    }

    public void updatePossibleActions() {
        this.possibleActionsUpdate = true;
        this.update();
    }
}
