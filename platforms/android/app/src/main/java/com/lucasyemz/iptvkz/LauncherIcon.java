package com.lucasyemz.iptvkz;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

/**
 * O ícone do app é sempre o do IPTVKZ (vermelho; âmbar no Beta), como a abertura: o tema escolhido vale só dentro do
 * app. Até a 1.2.4 dava para trocar a cor do ícone (um atalho activity-alias por cor no manifesto). Quem trocou volta
 * ao padrão na primeira abertura depois de atualizar. Os atalhos coloridos continuam no manifesto, desligados: sem
 * eles, quem estava com um deles ligado ficaria sem ícone até abrir o app (e não teria por onde abrir).
 */
final class LauncherIcon {
    private static final String[] COLORS = {"Blue", "Green", "Purple", "Pink", "Cyan"};

    private static ComponentName alias(Context c, String suffix) {
        // o nome do atalho segue o namespace do código, não o pacote (o Beta tem outro applicationId)
        return new ComponentName(c.getPackageName(), "com.lucasyemz.iptvkz.Launcher" + suffix);
    }

    /** Volta ao ícone padrão se algum colorido estiver ligado. Liga o padrão antes de desligar, para nunca ficar sem. */
    static void reset(Context c) {
        PackageManager pm = c.getPackageManager();
        int on = PackageManager.COMPONENT_ENABLED_STATE_ENABLED, normal = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
        try {
            boolean colored = false;
            for (String color : COLORS) colored |= pm.getComponentEnabledSetting(alias(c, color)) == on;
            if (!colored) return;
            pm.setComponentEnabledSetting(alias(c, ""), normal, PackageManager.DONT_KILL_APP);
            for (String color : COLORS) pm.setComponentEnabledSetting(alias(c, color), normal, PackageManager.DONT_KILL_APP);
        } catch (RuntimeException e) {
            // fica como está; tenta de novo na próxima abertura
        }
    }

    private LauncherIcon() {
    }
}
