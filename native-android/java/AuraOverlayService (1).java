package com.itsaura.copilot;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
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
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.util.Locale;
import java.util.Random;

public class AuraOverlayService extends Service {
    public static AuraOverlayService instance;
    private WindowManager windowManager;
    private LinearLayout rootLayout;
    private LinearLayout menuLayout;
    private LinearLayout waveLayout;
    private View[] waveBars = new View[4];
    private TextView btnMic;
    private TextView btnCapture;
    private TextView btnExpand;
    private TextView btnClose;

    private boolean isMenuOpen = false;
    private boolean isMicOn = false;
    private boolean isCaptureOn = true;
    private boolean isSpeaking = false;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private int screenWidth = 540;
    private int screenHeight = 960;
    private int screenDensity;

    private MediaRecorder mediaRecorder;
    private File audioFile;

    private TextToSpeech tts;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Random random = new Random();

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        screenDensity = metrics.densityDpi;
        float ratio = (float) metrics.heightPixels / (float) metrics.widthPixels;
        screenWidth = 540;
        screenHeight = (int) (540 * ratio);

        initTts();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(1, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(1, buildNotification());
        }

        if (rootLayout == null) {
            createFloatingBubble();
            startWaveAnimator();
        }

        if (intent != null && intent.hasExtra("data")) {
            int resultCode = intent.getIntExtra("resultCode", Activity.RESULT_CANCELED);
            Intent data = intent.getParcelableExtra("data");
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            if (mpm != null && data != null) {
                mediaProjection = mpm.getMediaProjection(resultCode, data);
                setupVirtualDisplay();
                startAutoScreenLoop();
            }
        }
        return START_STICKY;
    }

    private void initTts() {
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                Locale urPk = new Locale("ur", "PK");
                int res = tts.setLanguage(urPk);
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(new Locale("hi", "IN"));
                }
                tts.setPitch(1.08f);
                tts.setSpeechRate(1.02f);
                try {
                    for (Voice v : tts.getVoices()) {
                        if (v.getName().toLowerCase().contains("female") &&
                           (v.getLocale().getLanguage().equals("ur") || v.getLocale().getLanguage().equals("hi"))) {
                            tts.setVoice(v);
                            break;
                        }
                    }
                } catch (Exception ignored) {}

                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { isSpeaking = true; requestAudioDucking(); }
                    @Override public void onDone(String id) { isSpeaking = false; abandonAudioDucking(); }
                    @Override public void onError(String id) { isSpeaking = false; abandonAudioDucking(); }
                });
            }
        });
    }

    public void speakPakistaniUrdu(String text) {
        if (text == null || text.trim().isEmpty() || tts == null) return;
        handler.post(() -> tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "AURA_GUIDE"));
    }

    private void requestAudioDucking() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build())
                .build();
            audioManager.requestAudioFocus(focusRequest);
        } else {
            audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
        }
    }

    private void abandonAudioDucking() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        } else {
            audioManager.abandonAudioFocus(null);
        }
    }

    private void createFloatingBubble() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        try {
            int layoutFlag = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            final WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                layoutFlag,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.TOP | Gravity.END;
            params.x = 24;
            params.y = 320;

            rootLayout = new LinearLayout(this);
            rootLayout.setOrientation(LinearLayout.HORIZONTAL);
            rootLayout.setGravity(Gravity.CENTER_VERTICAL);

            menuLayout = new LinearLayout(this);
            menuLayout.setOrientation(LinearLayout.HORIZONTAL);
            menuLayout.setVisibility(View.GONE);
            GradientDrawable menuBg = new GradientDrawable();
            menuBg.setColor(Color.parseColor("#EE121215"));
            menuBg.setCornerRadius(60f);
            menuBg.setStroke(2, Color.parseColor("#33FFFFFF"));
            menuLayout.setBackground(menuBg);
            menuLayout.setPadding(16, 12, 16, 12);

            btnMic = createMenuIconButton("MIC", false);
            btnCapture = createMenuIconButton("CAP", true);
            btnExpand = createMenuIconButton("APP", false);
            btnClose = createMenuIconButton("END", false);

            btnMic.setOnClickListener(v -> toggleMic());
            btnCapture.setOnClickListener(v -> toggleCapture());
            btnExpand.setOnClickListener(v -> {
                Intent openApp = new Intent(this, MainActivity.class);
                openApp.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(openApp);
                stopSelf();
            });
            btnClose.setOnClickListener(v -> {
                if (MainActivity.instance != null) MainActivity.instance.finishAffinity();
                stopSelf();
            });

            menuLayout.addView(btnMic);
            menuLayout.addView(btnCapture);
            menuLayout.addView(btnExpand);
            menuLayout.addView(btnClose);

            LinearLayout bubbleContainer = new LinearLayout(this);
            bubbleContainer.setOrientation(LinearLayout.VERTICAL);
            bubbleContainer.setGravity(Gravity.CENTER);

            waveLayout = new LinearLayout(this);
            waveLayout.setOrientation(LinearLayout.HORIZONTAL);
            waveLayout.setGravity(Gravity.CENTER);
            waveLayout.setPadding(0, 0, 0, 8);
            for (int i = 0; i < 4; i++) {
                View bar = new View(this);
                GradientDrawable barBg = new GradientDrawable();
                barBg.setColor(Color.parseColor("#FF5E00"));
                barBg.setCornerRadius(6f);
                bar.setBackground(barBg);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(8, 10);
                lp.setMargins(3, 0, 3, 0);
                bar.setLayoutParams(lp);
                waveBars[i] = bar;
                waveLayout.addView(bar);
            }

            View orb = new View(this);
            GradientDrawable orbBg = new GradientDrawable();
            orbBg.setShape(GradientDrawable.OVAL);
            orbBg.setColors(new int[]{Color.parseColor("#FF5E00"), Color.parseColor("#1A1A1D")});
            orbBg.setStroke(4, Color.parseColor("#FF8533"));
            orb.setBackground(orbBg);
            orb.setLayoutParams(new LinearLayout.LayoutParams(126, 126));

            bubbleContainer.addView(waveLayout);
            bubbleContainer.addView(orb);

            orb.setOnTouchListener(new View.OnTouchListener() {
                private int initialX;
                private int initialY;
                private float initialTouchX;
                private float initialTouchY;
                private long touchStart;

                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    switch (event.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            initialX = params.x;
                            initialY = params.y;
                            initialTouchX = event.getRawX();
                            initialTouchY = event.getRawY();
                            touchStart = System.currentTimeMillis();
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            params.x = initialX + (int) (initialTouchX - event.getRawX());
                            params.y = initialY + (int) (event.getRawY() - initialTouchY);
                            windowManager.updateViewLayout(rootLayout, params);
                            return true;
                        case MotionEvent.ACTION_UP:
                            if (System.currentTimeMillis() - touchStart < 220) {
                                isMenuOpen = !isMenuOpen;
                                menuLayout.setVisibility(isMenuOpen ? View.VISIBLE : View.GONE);
                            }
                            return true;
                    }
                    return false;
                }
            });

            rootLayout.addView(menuLayout);
            rootLayout.addView(bubbleContainer);
            windowManager.addView(rootLayout, params);
        } catch (Exception ignored) {}
    }

    private TextView createMenuIconButton(String label, boolean active) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextSize(10f);
        btn.setGravity(Gravity.CENTER);
        btn.setTextColor(active ? Color.WHITE : Color.parseColor("#A1A1AA"));
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(active ? Color.parseColor("#FF5E00") : Color.parseColor("#242429"));
        btn.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(88, 88);
        lp.setMargins(8, 0, 8, 0);
        btn.setLayoutParams(lp);
        return btn;
    }

    private void updateButtonState(TextView btn, boolean active) {
        if (btn == null) return;
        GradientDrawable bg = (GradientDrawable) btn.getBackground();
        bg.setColor(active ? Color.parseColor("#FF5E00") : Color.parseColor("#242429"));
        btn.setTextColor(active ? Color.WHITE : Color.parseColor("#A1A1AA"));
    }

    private void toggleMic() {
        if (!isMicOn) {
            if (!isCaptureOn) {
                speakPakistaniUrdu("Please pehle capture screen option on karein.");
                return;
            }
            startVoiceRecording();
            isMicOn = true;
            updateButtonState(btnMic, true);
        } else {
            isMicOn = false;
            updateButtonState(btnMic, false);
            String audioB64 = stopVoiceRecording();
            sendFrameAndAudioToBrain(audioB64);
        }
    }

    private void toggleCapture() {
        isCaptureOn = !isCaptureOn;
        updateButtonState(btnCapture, isCaptureOn);
    }

    private void startVoiceRecording() {
        try {
            audioFile = new File(getCacheDir(), "aura_cmd.m4a");
            mediaRecorder = new MediaRecorder();
            mediaRecorder.setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION);
            mediaRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mediaRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            mediaRecorder.setAudioSamplingRate(16000);
            mediaRecorder.setOutputFile(audioFile.getAbsolutePath());
            mediaRecorder.prepare();
            mediaRecorder.start();
        } catch (Exception ignored) {}
    }

    private String stopVoiceRecording() {
        try {
            if (mediaRecorder != null) {
                mediaRecorder.stop();
                mediaRecorder.release();
                mediaRecorder = null;
            }
            if (audioFile != null && audioFile.exists()) {
                byte[] bytes = new byte[(int) audioFile.length()];
                FileInputStream fis = new FileInputStream(audioFile);
                fis.read(bytes);
                fis.close();
                return Base64.encodeToString(bytes, Base64.NO_WRAP);
            }
        } catch (Exception ignored) {}
        return "";
    }

    private void setupVirtualDisplay() {
        if (mediaProjection == null) return;
        imageReader = ImageReader.newInstance(screenWidth, screenHeight, PixelFormat.RGBA_8888, 2);
        virtualDisplay = mediaProjection.createVirtualDisplay(
            "AuraScreen", screenWidth, screenHeight, screenDensity,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(), null, handler
        );
    }

    private String captureScreenBase64() {
        if (imageReader == null || !isCaptureOn) return "";
        Image image = null;
        try {
            image = imageReader.acquireLatestImage();
            if (image == null) return "";
            Image.Plane[] planes = image.getPlanes();
            ByteBuffer buffer = planes[0].getBuffer();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int rowPadding = rowStride - pixelStride * screenWidth;

            Bitmap bitmap = Bitmap.createBitmap(
                screenWidth + rowPadding / pixelStride, screenHeight, Bitmap.Config.ARGB_8888
            );
            bitmap.copyPixelsFromBuffer(buffer);
            Bitmap cropped = Bitmap.createBitmap(bitmap, 0, 0, screenWidth, screenHeight);

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            cropped.compress(Bitmap.CompressFormat.JPEG, 60, baos);
            bitmap.recycle();
            cropped.recycle();
            return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        } finally {
            if (image != null) image.close();
        }
    }

    private void sendFrameAndAudioToBrain(String audioBase64) {
        String imgB64 = captureScreenBase64();
        if (MainActivity.instance != null) {
            String js = String.format(
                "if(window.onAuraScreenFrame){window.onAuraScreenFrame('%s','%s','audio/mp4',%b);}",
                imgB64, audioBase64, isCaptureOn
            );
            MainActivity.instance.evaluateJs(js);
        }
    }

    private void startAutoScreenLoop() {
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (isCaptureOn && !isMicOn && !isSpeaking) {
                    sendFrameAndAudioToBrain("");
                }
                handler.postDelayed(this, 3500);
            }
        }, 3500);
    }

    private void startWaveAnimator() {
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                for (View bar : waveBars) {
                    if (bar != null) {
                        LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) bar.getLayoutParams();
                        lp.height = isSpeaking ? (12 + random.nextInt(26)) : 8;
                        bar.setLayoutParams(lp);
                    }
                }
                handler.postDelayed(this, 130);
            }
        }, 130);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                "aura_copilot", "It's Aura Live Co-Pilot", NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification() {
        return new NotificationCompat.Builder(this, "aura_copilot")
            .setContentTitle("It's Aura Co-Pilot Active")
            .setContentText("Watching screen and ready for voice commands")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .build();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        handler.removeCallbacksAndMessages(null);
        if (rootLayout != null && windowManager != null) {
            try { windowManager.removeView(rootLayout); } catch (Exception ignored) {}
        }
        if (virtualDisplay != null) virtualDisplay.release();
        if (mediaProjection != null) mediaProjection.stop();
        if (tts != null) { tts.stop(); tts.shutdown(); }
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
