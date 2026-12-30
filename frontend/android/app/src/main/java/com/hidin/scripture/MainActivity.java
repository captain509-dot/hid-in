package com.hidin.scripture;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // SEC-08: Never leave WebView remote debugging enabled in release builds
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    }
}
