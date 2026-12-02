package com.lucasyemz.iptvkz;

import android.content.Context;

/**
 * Versão da Google Play: o ícone é o da própria MainActivity (src/play/AndroidManifest.xml), sem atalhos
 * activity-alias e sem ligar ou desligar componentes. A Play recusou a 1.2.4 por "ocultar o ícone" (troca de cor do
 * ícone), então aqui não sobra nada disso. A volta ao ícone padrão de quem trocou fica só no canal Developer.
 */
final class LauncherIcon {
    static void reset(Context c) {
    }

    private LauncherIcon() {
    }
}
