# Tauri constructs the plugin and invokes its commands by name; Android starts
# the foreground service by class name.
-keep class com.xinyuan.readingpartner.keepalive.BackgroundKeepalivePlugin {
    public <init>(android.app.Activity);
    @app.tauri.annotation.Command public <methods>;
}
-keep class com.xinyuan.readingpartner.keepalive.BackgroundKeepaliveService {
    *;
}
