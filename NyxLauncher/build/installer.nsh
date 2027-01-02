; Extra NSIS settings for NYX Launcher (included by electron-builder through nsis.include).
; MUI_BGCOLOR / MUI_TEXTCOLOR colour the installer header and the welcome/finish pages. They are guarded so a
; build that already defines them does not fail with "already defined".
!macro customHeader
  !ifndef MUI_BGCOLOR
    !define MUI_BGCOLOR "0A0A0C"
  !endif
  !ifndef MUI_TEXTCOLOR
    !define MUI_TEXTCOLOR "E6E6EA"
  !endif
  BrandingText "NYX Launcher"
!macroend
