package com.example.app;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(Cofre.class);
        super.onCreate(savedInstanceState);
        // La hora y los botones del sistema, en blanco: van sobre las bandas de color de la app.
        SystemBarStyle claros = SystemBarStyle.dark(Color.TRANSPARENT);
        EdgeToEdge.enable(this, claros, claros);
    }
}
