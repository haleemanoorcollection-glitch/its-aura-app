package com.itsaura.copilot;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaRecorder;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

public class AuraOverlayService extends Service {

    private static final String TAG = "AuraOverlayService";
    private static final String CHANNEL_ID = "aura_overlay_channel";
    private static final int NOTIF_ID = 1;

    public static final String EXTRA_RESULT_CODE = "extra_result_code";
    public static final String EXTRA_RESULT_DATA = "extra_result_data";

    private WindowManager windowManager;
    private View bubbleView;
    private View menuView;
    private LinearLayout waveBars;
    private View[] bars = new View[4];
    private WindowManager.LayoutParams bubbleParams;
    private WindowManager.LayoutParams menuParams;

    private boolean isCaptureOn = false;
    private boolean isMicOn = false;
    private boolean isSpeaking = false;
    private boolean isMenuOpen = false;

    private MediaProjectionManager mpm;
    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private int projWidth = 720;
    private int projHeight = 1280;
    private int projDpi = 320;
    private int resultCode = -1;
    private Intent resultData = null;

    private MediaRecorder mediaRecorder;
    private File audioFile;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable captureLoopRunnable;

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private int originalVolume = -1;

    private final Runnable animator = new Runnable() {
        @Override
        public void run() {
            try {
                animateWaveBars();
            } catch (Throwable t) {
                Log.e(TAG, "animator error", t);
            }
            handler.postDelayed(this, 120);
        }
    };

    /* --------------------------------------------------------------------
       Lifecycle
       -------------------------------------------------------------------- */
    @Override
    public void onCreate() {
        super.onCreate();
        try {
            windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            initTts();
            createNotificationChannel();
        } catch (Throwable t) {
            Log.e(TAG, "onCreate error", t);
        }
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        try {
            if (intent != null) {
                if (intent.hasExtra(EXTRA_RESULT_CODE)) {
                    resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, -1);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
                } else {
                    resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA);
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else {
                startForeground(NOTIF_ID, buildNotification());
            }

            if (mediaProjection == null && mpm != null && resultCode != -1 && resultData != null) {
                try {
                    mediaProjection = mpm.getMediaProjection(resultCode, resultData);
                } catch (Throwable t) {
                    Log.e(TAG, "getMediaProjection error", t);
                }
            }

            createFloatingBubble();
            startCaptureLoop();
            handler.post(animator);
        } catch (Throwable t) {
            Log.e(TAG, "onStartCommand error", t);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        try {
            handler.removeCallbacksAndMessages(null);
            stopAudioRecording();
            stopCaptureLoop();
            releaseProjection();
            releaseTts();
            removeBubble();
        } catch (Throwable t) {
            Log.e(TAG, "onDestroy error", t);
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /* --------------------------------------------------------------------
       Notification
       -------------------------------------------------------------------- */
    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Aura Co-Pilot", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Aura floating co-pilot running");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("It's Aura Co-Pilot")
                .setContentText("Floating assistant is active")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    /* --------------------------------------------------------------------
       Floating Bubble + Menu
       -------------------------------------------------------------------- */
    private void createFloatingBubble() {
        try {
            if (!Settings.canDrawOverlays(this)) {
                Log.w(TAG, "Overlay permission not granted");
                return;
            }
            if (windowManager == null) return;
            if (bubbleView != null) return;

            int bubbleSize = dp(60);
            bubbleParams = new WindowManager.LayoutParams(
                    bubbleSize, bubbleSize,
                    overlayType(),
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT);
            bubbleParams.gravity = Gravity.TOP | Gravity.START;
            bubbleParams.x = getResources().getDisplayMetrics().widthPixels - bubbleSize - dp(12);
            bubbleParams.y = getResources().getDisplayMetrics().heightPixels / 2;

            FrameLayout container = new FrameLayout(this);

            View circle = new View(this);
            GradientDrawable circleBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#FF5E00"), Color.parseColor("#FF8533")});
            circleBg.setShape(GradientDrawable.OVAL);
            circleBg.setStroke(dp(2), Color.parseColor("#0E0E10"));
            circle.setBackground(circleBg);
            FrameLayout.LayoutParams circleLp = new FrameLayout.LayoutParams(bubbleSize, bubbleSize);
            container.addView(circle, circleLp);

            TextView mark = new TextView(this);
            mark.setText("A");
            mark.setTextColor(Color.parseColor("#0A0A0A"));
            mark.setTextSize(22f);
            mark.setTypeface(mark.getTypeface(), android.graphics.Typeface.BOLD);
            FrameLayout.LayoutParams markLp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT);
            markLp.gravity = Gravity.CENTER;
            container.addView(mark, markLp);

            waveBars = new LinearLayout(this);
            waveBars.setOrientation(LinearLayout.VERTICAL);
            waveBars.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);
            FrameLayout.LayoutParams waveLp = new FrameLayout.LayoutParams(
                    dp(16), bubbleSize);
            waveLp.gravity = Gravity.END | Gravity.TOP;
            waveLp.rightMargin = -dp(20);
            container.addView(waveBars, waveLp);

            for (int i = 0; i < 4; i++) {
                View bar = new View(this);
                GradientDrawable barBg = new GradientDrawable();
                barBg.setShape(GradientDrawable.RECTANGLE);
                barBg.setCornerRadius(dp(2));
                barBg.setColor(Color.parseColor("#FF5E00"));
                bar.setBackground(barBg);
                LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(dp(3), dp(6));
                barLp.bottomMargin = dp(3);
                waveBars.addView(bar, barLp);
                bars[i] = bar;
            }

            attachDragHandler(container);
            container.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    toggleMenu();
                }
            });

            bubbleView = container;
            windowManager.addView(bubbleView, bubbleParams);
        } catch (Throwable t) {
            Log.e(TAG, "createFloatingBubble error", t);
        }
    }

    private void attachDragHandler(View view) {
        final int[] startX = new int[1];
        final int[] startY = new int[1];
        final float[] touchX = new float[1];
        final float[] touchY = new float[1];
        final boolean[] moved = new boolean[1];

        view.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX[0] = bubbleParams.x;
                        startY[0] = bubbleParams.y;
                        touchX[0] = event.getRawX();
                        touchY[0] = event.getRawY();
                        moved[0] = false;
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - touchX[0];
                        float dy = event.getRawY() - touchY[0];
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) moved[0] = true;
                        bubbleParams.x = startX[0] + (int) dx;
                        bubbleParams.y = startY[0] + (int) dy;
                        try {
                            if (windowManager != null && bubbleView != null) {
                                windowManager.updateViewLayout(bubbleView, bubbleParams);
                            }
                        } catch (Throwable t) {}
                        if (isMenuOpen) positionMenu();
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved[0]) {
                            v.performClick();
                        }
                        return true;
                }
                return false;
            }
        });
    }

    private void toggleMenu() {
        try {
            if (isMenuOpen) {
                closeMenu();
            } else {
                openMenu();
            }
        } catch (Throwable t) {
            Log.e(TAG, "toggleMenu error", t);
        }
    }

    private void openMenu() {
        if (windowManager == null || isMenuOpen) return;
        try {
            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            GradientDrawable bg = new GradientDrawable();
            bg.setShape(GradientDrawable.RECTANGLE);
            bg.setCornerRadius(dp(32));
            bg.setColor(Color.parseColor("#E60E0E10"));
            bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
            pill.setBackground(bg);
            pill.setPadding(dp(8), dp(6), dp(8), dp(6));

            pill.addView(makeMenuButton("MIC", new Runnable() {
                @Override public void run() { handleMicTap(); }
            }));
            pill.addView(makeMenuButton("CAP", new Runnable() {
                @Override public void run() { handleCapTap(); }
            }));
            pill.addView(makeMenuButton("APP", new Runnable() {
                @Override public void run() { handleAppTap(); }
            }));
            pill.addView(makeMenuButton("END", new Runnable() {
                @Override public void run() { handleEndTap(); }
            }));

            menuParams = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    overlayType(),
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT);
            menuParams.gravity = Gravity.TOP | Gravity.START;
            positionMenu();

            menuView = pill;
            windowManager.addView(menuView, menuParams);
            isMenuOpen = true;
            updateCapVisual();
        } catch (Throwable t) {
            Log.e(TAG, "openMenu error", t);
        }
    }

    private void closeMenu() {
        try {
            if (menuView != null && windowManager != null) {
                windowManager.removeView(menuView);
            }
        } catch (Throwable t) {}
        menuView = null;
        isMenuOpen = false;
    }

    private void positionMenu() {
        if (menuView == null || bubbleParams == null || menuParams == null) return;
        try {
            menuParams.x = Math.max(dp(8), bubbleParams.x - dp(230));
            menuParams.y = bubbleParams.y + dp(12);
            windowManager.updateViewLayout(menuView, menuParams);
        } catch (Throwable t) {}
    }

    private View makeMenuButton(String label, final Runnable action) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(Color.parseColor("#F5F5F7"));
        btn.setTextSize(11f);
        btn.setTypeface(btn.getTypeface(), android.graphics.Typeface.BOLD);
        btn.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(Color.parseColor("#16161A"));
        bg.setStroke(dp(1), Color.parseColor("#26FFFFFF"));
        btn.setBackground(bg);
        int size = dp(46);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size, size);
        lp.leftMargin = dp(4);
        lp.rightMargin = dp(4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                try { action.run(); } catch (Throwable t) {
                    Log.e(TAG, "menu action error", t);
                }
            }
        });
        btn.setTag(label);
        return btn;
    }

    private void updateCapVisual() {
        if (menuView instanceof LinearLayout) {
            LinearLayout pill = (LinearLayout) menuView;
            for (int i = 0; i < pill.getChildCount(); i++) {
                View child = pill.getChildAt(i);
                if ("CAP".equals(child.getTag())) {
                    GradientDrawable bg = new GradientDrawable();
                    bg.setShape(GradientDrawable.OVAL);
                    if (isCaptureOn) {
                        bg.setColor(Color.parseColor("#FF5E00"));
                        ((TextView) child).setTextColor(Color.parseColor("#0A0A0A"));
                    } else {
                        bg.setColor(Color.parseColor("#16161A"));
                        ((TextView) child).setTextColor(Color.parseColor("#F5F5F7"));
                    }
                    bg.setStroke(dp(1), Color.parseColor("#26FFFFFF"));
                    child.setBackground(bg);
                }
                if ("MIC".equals(child.getTag())) {
                    GradientDrawable bg = new GradientDrawable();
                    bg.setShape(GradientDrawable.OVAL);
                    if (isMicOn) {
                        bg.setColor(Color.parseColor("#30D158"));
                        ((TextView) child).setTextColor(Color.parseColor("#0A0A0A"));
                    } else {
                        bg.setColor(Color.parseColor("#16161A"));
                        ((TextView) child).setTextColor(Color.parseColor("#F5F5F7"));
                    }
                    bg.setStroke(dp(1), Color.parseColor("#26FFFFFF"));
                    child.setBackground(bg);
                }
            }
        }
    }

    private void removeBubble() {
        try {
            closeMenu();
            if (bubbleView != null && windowManager != null) {
                windowManager.removeView(bubbleView);
            }
        } catch (Throwable t) {}
        bubbleView = null;
    }

    private int overlayType() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
        }
        return WindowManager.LayoutParams.TYPE_PHONE;
    }

    /* --------------------------------------------------------------------
       Menu Actions
       -------------------------------------------------------------------- */
    private void handleMicTap() {
        if (!isCaptureOn) {
            speak("Please pehle capture screen option on karein.");
            return;
        }
        if (isMicOn) {
            stopAudioRecording();
        } else {
            startAudioRecording();
        }
        updateCapVisual();
    }

    private void handleCapTap() {
        isCaptureOn = !isCaptureOn;
        updateCapVisual();
    }

    private void handleAppTap() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Throwable t) {
            Log.e(TAG, "handleAppTap error", t);
        }
        try { stopSelf(); } catch (Throwable t) {}
    }

    private void handleEndTap() {
        try {
            if (MainActivity.instance != null) {
                try { MainActivity.instance.finish(); } catch (Throwable t) {}
            }
        } catch (Throwable t) {}
        try { stopSelf(); } catch (Throwable t) {}
    }

    /* --------------------------------------------------------------------
       Audio Recording
       -------------------------------------------------------------------- */
    private void startAudioRecording() {
        try {
            File dir = getCacheDir();
            audioFile = new File(dir, "aura_rec_" + SystemClock.uptimeMillis() + ".m4a");
            mediaRecorder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    ? new MediaRecorder(this)
                    : new MediaRecorder();
            mediaRecorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            mediaRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mediaRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            mediaRecorder.setAudioSamplingRate(16000);
            mediaRecorder.setAudioChannels(1);
            mediaRecorder.setAudioEncodingBitRate(32000);
            mediaRecorder.setOutputFile(audioFile.getAbsolutePath());
            mediaRecorder.prepare();
            mediaRecorder.start();
            isMicOn = true;
        } catch (Throwable t) {
            Log.e(TAG, "startAudioRecording error", t);
            isMicOn = false;
            releaseRecorder();
        }
    }

    private void stopAudioRecording() {
        if (!isMicOn) return;
        try {
            if (mediaRecorder != null) {
                try { mediaRecorder.stop(); } catch (Throwable t) {}
            }
        } catch (Throwable t) {}
        releaseRecorder();
        isMicOn = false;

        // Trigger a single evaluation now that recording finished
        handler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    captureFrameAndEvaluate();
                } catch (Throwable t) {
                    Log.e(TAG, "post-mic capture error", t);
                }
            }
        });
    }

    private void releaseRecorder() {
        try {
            if (mediaRecorder != null) {
                try { mediaRecorder.reset(); } catch (Throwable t) {}
                try { mediaRecorder.release(); } catch (Throwable t) {}
            }
        } catch (Throwable t) {}
        mediaRecorder = null;
    }

    private String readAudioBase64() {
        if (audioFile == null || !audioFile.exists()) return "";
        FileInputStream in = null;
        try {
            in = new FileInputStream(audioFile);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int r;
            while ((r = in.read(buf)) != -1) {
                bos.write(buf, 0, r);
            }
            byte[] bytes = bos.toByteArray();
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Throwable t) {
            Log.e(TAG, "readAudioBase64 error", t);
            return "";
        } finally {
            try { if (in != null) in.close(); } catch (Throwable t) {}
        }
    }

    /* --------------------------------------------------------------------
       Screen Capture
       -------------------------------------------------------------------- */
    private void startCaptureLoop() {
        stopCaptureLoop();
        captureLoopRunnable = new Runnable() {
            @Override
            public void run() {
                try {
                    if (isCaptureOn && !isMicOn && !isSpeaking) {
                        captureFrameAndEvaluate();
                    }
                } catch (Throwable t) {
                    Log.e(TAG, "capture loop error", t);
                }
                handler.postDelayed(this, 3500);
            }
        };
        handler.postDelayed(captureLoopRunnable, 3500);
    }

    private void stopCaptureLoop() {
        if (captureLoopRunnable != null) {
            handler.removeCallbacks(captureLoopRunnable);
            captureLoopRunnable = null;
        }
    }

    private void ensureProjection() {
        if (mediaProjection == null && mpm != null && resultCode != -1 && resultData != null) {
            try {
                mediaProjection = mpm.getMediaProjection(resultCode, resultData);
            } catch (Throwable t) {
                Log.e(TAG, "ensureProjection error", t);
            }
        }
    }

    private void captureFrameAndEvaluate() {
        if (!isCaptureOn) return;
        ensureProjection();
        if (mediaProjection == null) return;

        final String audioB64 = readAudioBase64();
        final boolean capOn = isCaptureOn;

        try {
            DisplayMetrics metrics = getResources().getDisplayMetrics();
            int screenW = metrics.widthPixels;
            int screenH = metrics.heightPixels;
            projDpi = metrics.densityDpi;
            projHeight = screenH;
            projWidth = Math.max(1, (int) (540f * screenW / screenH));

            if (imageReader == null) {
                imageReader = ImageReader.newInstance(projWidth, projHeight, PixelFormat.RGBA_8888, 2);
            }
            if (virtualDisplay == null) {
                virtualDisplay = mediaProjection.createVirtualDisplay(
                        "AuraCapture",
                        projWidth, projHeight, projDpi,
                        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                        imageReader.getSurface(), null, handler);
            }

            handler.postDelayed(new Runnable() {
                @Override
                public void run() {
                    try {
                        Image image = imageReader.acquireLatestImage();
                        if (image == null) {
                            dispatchEvaluate("", audioB64, capOn);
                            return;
                        }
                        String imgB64 = encodeImageToJpegBase64(image);
                        image.close();
                        dispatchEvaluate(imgB64, audioB64, capOn);
                    } catch (Throwable t) {
                        Log.e(TAG, "capture runnable error", t);
                        dispatchEvaluate("", audioB64, capOn);
                    }
                }
            }, 120);
        } catch (Throwable t) {
            Log.e(TAG, "captureFrameAndEvaluate error", t);
        }
    }

    private String encodeImageToJpegBase64(Image image) {
        Bitmap bitmap = null;
        try {
            Image.Plane[] planes = image.getPlanes();
            if (planes.length == 0) return "";
            ByteBuffer buffer = planes[0].getBuffer();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int rowPadding = rowStride - pixelStride * image.getWidth();
            int bmpWidth = image.getWidth() + rowPadding / pixelStride;
            bitmap = Bitmap.createBitmap(bmpWidth, image.getHeight(), Bitmap.Config.ARGB_8888);
            bitmap.copyPixelsFromBuffer(buffer);
            Bitmap cropped = Bitmap.createBitmap(bitmap, 0, 0, image.getWidth(), image.getHeight());

            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            cropped.compress(Bitmap.CompressFormat.JPEG, 60, bos);
            cropped.recycle();
            return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable t) {
            Log.e(TAG, "encodeImageToJpegBase64 error", t);
            return "";
        } finally {
            try { if (bitmap != null) bitmap.recycle(); } catch (Throwable t) {}
        }
    }

    private void dispatchEvaluate(String imgB64, String audioB64, boolean capOn) {
        try {
            if (MainActivity.instance != null) {
                MainActivity.instance.evaluateJs(imgB64, audioB64, "audio/mp4", capOn);
            }
        } catch (Throwable t) {
            Log.e(TAG, "dispatchEvaluate error", t);
        }
    }

    private void releaseProjection() {
        try {
            if (virtualDisplay != null) virtualDisplay.release();
        } catch (Throwable t) {}
        virtualDisplay = null;
        try {
            if (imageReader != null) imageReader.close();
        } catch (Throwable t) {}
        imageReader = null;
        try {
            if (mediaProjection != null) mediaProjection.stop();
        } catch (Throwable t) {}
        mediaProjection = null;
    }

    /* --------------------------------------------------------------------
       Wave Bar Animation
       -------------------------------------------------------------------- */
    private long lastAnimTick = 0;

    private void animateWaveBars() {
        if (bars[0] == null) return;
        long now = SystemClock.uptimeMillis();
        if (now - lastAnimTick < 100) return;
        lastAnimTick = now;
        for (int i = 0; i < bars.length; i++) {
            if (bars[i] == null) continue;
            LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) bars[i].getLayoutParams();
            int h;
            if (isSpeaking) {
                double phase = (now / 140.0) + i * 0.9;
                int base = 6 + (int) (Math.abs(Math.sin(phase)) * 22);
                h = dp(base);
            } else {
                h = dp(4);
            }
            lp.height = h;
            bars[i].setLayoutParams(lp);
            bars[i].setAlpha(isSpeaking ? 1f : 0.35f);
        }
    }

    /* --------------------------------------------------------------------
       Text-to-Speech
       -------------------------------------------------------------------- */
    private void initTts() {
        try {
            tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int status) {
                    if (status == TextToSpeech.SUCCESS) {
                        ttsReady = true;
                        try {
                            int avail = tts.isLanguageAvailable(new Locale("ur", "PK"));
                            if (avail >= TextToSpeech.LANG_AVAILABLE) {
                                tts.setLanguage(new Locale("ur", "PK"));
                            } else {
                                tts.setLanguage(new Locale("hi", "IN"));
                            }
                            selectFemaleVoice();
                            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                                @Override public void onStart(String utteranceId) {
                                    isSpeaking = true;
                                }
                                @Override public void onDone(String utteranceId) {
                                    isSpeaking = false;
                                    releaseAudioFocus();
                                }
                                @Override public void onError(String utteranceId) {
                                    isSpeaking = false;
                                    releaseAudioFocus();
                                }
                            });
                        } catch (Throwable t) {
                            Log.e(TAG, "tts setup error", t);
                        }
                    }
                }
            });
        } catch (Throwable t) {
            Log.e(TAG, "initTts error", t);
        }
    }

    private void selectFemaleVoice() {
        try {
            if (tts == null) return;
            Set<Voice> voices = tts.getVoices();
            if (voices == null) return;
            for (Voice v : voices) {
                String name = v.getName() != null ? v.getName().toLowerCase(Locale.US) : "";
                String lang = v.getLocale() != null ? v.getLocale().getLanguage() : "";
                if ((lang.equals("ur") || lang.equals("hi")) &&
                        (name.contains("female") || name.contains("woman") || name.contains("f0") || name.contains("f1"))) {
                    try { tts.setVoice(v); return; } catch (Throwable t) {}
                }
            }
            for (Voice v : voices) {
                String lang = v.getLocale() != null ? v.getLocale().getLanguage() : "";
                if ((lang.equals("ur") || lang.equals("hi")) && !v.isNetworkConnectionRequired()) {
                    try { tts.setVoice(v); return; } catch (Throwable t) {}
                }
            }
        } catch (Throwable t) {
            Log.e(TAG, "selectFemaleVoice error", t);
        }
    }

    private void speak(String text) {
        if (text == null || text.length() == 0) return;
        try {
            if (!ttsReady || tts == null) {
                Log.w(TAG, "tts not ready");
                return;
            }
            requestAudioFocus();
            String id = UUID.randomUUID().toString();
            isSpeaking = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
            } else {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
            }
        } catch (Throwable t) {
            Log.e(TAG, "speak error", t);
            isSpeaking = false;
        }
    }

    private void requestAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(new AudioManager.OnAudioFocusChangeListener() {
                            @Override public void onAudioFocusChange(int focusChange) {}
                        })
                        .build();
                audioManager.requestAudioFocus(focusRequest);
            } else {
                audioManager.requestAudioFocus(null,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
        } catch (Throwable t) {
            Log.e(TAG, "requestAudioFocus error", t);
        }
    }

    private void releaseAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
                focusRequest = null;
            } else {
                audioManager.abandonAudioFocus(null);
            }
        } catch (Throwable t) {
            Log.e(TAG, "releaseAudioFocus error", t);
        }
    }

    private void releaseTts() {
        try {
            if (tts != null) {
                try { tts.stop(); } catch (Throwable t) {}
                try { tts.shutdown(); } catch (Throwable t) {}
            }
        } catch (Throwable t) {}
        tts = null;
        ttsReady = false;
    }

    /* --------------------------------------------------------------------
       Utils
       -------------------------------------------------------------------- */
    private int dp(int v) {
        try {
            return (int) (v * getResources().getDisplayMetrics().density);
        } catch (Throwable t) {
            return v;
        }
    }
    }
