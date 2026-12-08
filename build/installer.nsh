!macro customInit
  nsExec::Exec 'taskkill /IM Compositor.exe /F'
  Sleep 1500
!macroend
