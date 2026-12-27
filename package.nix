# SPDX-License-Identifier: AGPL-3.0-or-later
# History With Sona. Copyright (C) 2026 Carol and Josh (jhdrummer3).
# Cristy and Marshall talk with Piper, natural voices that run on this computer
# (from rhasspy/piper-voices). Cristy: the Kristin voice (LibriVox recordings,
# public domain). Marshall: the Joe voice (CC0). Without Piper, eSpeak NG talks.
{ lib, stdenv, fetchurl, gjs, gtk3, gobject-introspection, wrapGAppsHook3, gst_all_1, at-spi2-core
, gsettings-desktop-schemas, python3, espeak-ng, procps, piper-tts }:

let
  voices = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US";
  cristyModel = fetchurl { url = "${voices}/kristin/medium/en_US-kristin-medium.onnx"; hash = "sha256-WEmVf5Kcv3IMJY+EWGktYQP/8vDj07GcgllHS7BqGNQ="; };
  cristyConfig = fetchurl { url = "${voices}/kristin/medium/en_US-kristin-medium.onnx.json"; hash = "sha256-VoFCbUrq0iGV3nBTHu7t20ZJPPr/xXZLLqPbc0KLZRw="; };
  marshallModel = fetchurl { url = "${voices}/joe/medium/en_US-joe-medium.onnx"; hash = "sha256-q/S5mONARcvQDq8FDeLeYg+B3tbri4WiSwIqHCs/CNI="; };
  marshallConfig = fetchurl { url = "${voices}/joe/medium/en_US-joe-medium.onnx.json"; hash = "sha256-m5GmUgkP+opJ42Vpr6msyOrSs6IqlQ6ObKEZFPPoXVY="; };
in stdenv.mkDerivation {
  pname = "history-with-sona";
  version = "1.2.0";
  src = lib.cleanSource ./.;
  nativeBuildInputs = [ wrapGAppsHook3 gobject-introspection ];
  buildInputs = [ gjs gtk3 at-spi2-core gsettings-desktop-schemas gst_all_1.gstreamer gst_all_1.gst-plugins-base gst_all_1.gst-plugins-good ];
  dontBuild = true;
  installPhase = ''
    runHook preInstall
    d=$out/share/history-with-sona
    mkdir -p $d/voices $out/bin $out/libexec
    cp -r www linux content LICENSE $d/
    cat > $out/bin/history-with-sona <<SH
    #!${stdenv.shell}
    exec ${gjs}/bin/gjs $d/linux/main.js "\$@"
    SH
    chmod +x $out/bin/history-with-sona
    install -Dm644 data/org.sona.History.desktop $out/share/applications/org.sona.History.desktop
    install -Dm644 data/org.sona.History.svg $out/share/icons/hicolor/scalable/apps/org.sona.History.svg
    # The voice helper runs with Piper's own Python and libraries
    # (the first three lines of Piper's program set them up).
    v=$out/libexec/history-with-sona-voices
    head -n 3 ${piper-tts}/bin/.piper-wrapped > $v
    grep -q site.addsitedir $v || { echo "Piper's program changed: update package.nix"; exit 1; }
    cat linux/voice_helper.py >> $v
    chmod +x $v
    ln -s ${cristyModel} $d/voices/cristy.onnx; ln -s ${cristyConfig} $d/voices/cristy.onnx.json
    ln -s ${marshallModel} $d/voices/marshall.onnx; ln -s ${marshallConfig} $d/voices/marshall.onnx.json
    printf 'helper=%s\ncristy=%s\nmarshall=%s\n' $v $d/voices/cristy.onnx $d/voices/marshall.onnx > $d/linux/natural_voices.cfg
    runHook postInstall
  '';
  preFixup = ''
    gappsWrapperArgs+=(--prefix PATH : ${lib.makeBinPath [ python3 espeak-ng procps gjs ]})
  '';
  # Both voices really speak.
  doInstallCheck = true;
  installCheckPhase = ''
    $out/libexec/history-with-sona-voices --check $out/share/history-with-sona/voices/cristy.onnx $out/share/history-with-sona/voices/marshall.onnx
  '';
  meta = {
    description = "History courses from first grade through college, with textbooks, lessons, quizzes, study guides and final exams, read aloud by Cristy and Marshall";
    homepage = "https://github.com/carol-weeks/history-with-sona";
    license = lib.licenses.agpl3Plus;
    mainProgram = "history-with-sona";
    platforms = lib.platforms.linux;
  };
}
