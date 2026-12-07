package com.fakha50.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        createNotificationChannels();
    }

    // قناة إشعارات الطلبات الجديدة (للمسؤول): أولوية عالية ونغمة التطبيق app_alarm.
    // الإشعار عالي الأولوية يضيء الشاشة ويرن حتى والهاتف مقفول، بدون أي أذونات إضافية.
    // ملاحظة: أندرويد لا يسمح بتغيير نغمة القناة بعد إنشائها؛ لتغييرها يلزم اسم قناة جديد.
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;

        NotificationChannel ordersChannel = new NotificationChannel(
            "new_orders",
            "طلبات جديدة",
            NotificationManager.IMPORTANCE_HIGH
        );
        ordersChannel.setDescription("تنبيهات الطلبات الجديدة للمسؤول");
        ordersChannel.enableVibration(true);
        ordersChannel.setVibrationPattern(new long[]{0, 500, 250, 500, 250, 1000});
        ordersChannel.enableLights(true);
        ordersChannel.setLightColor(0xFFFF4500);
        ordersChannel.setShowBadge(true);
        ordersChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);

        Uri soundUri = Uri.parse("android.resource://" + getPackageName() + "/raw/app_alarm");
        AudioAttributes audioAttrs = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .build();
        ordersChannel.setSound(soundUri, audioAttrs);

        manager.createNotificationChannel(ordersChannel);
    }
}
