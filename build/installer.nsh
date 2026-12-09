!macro customInit
  nsExec::Exec 'taskkill /IM Compositor.exe /F'
  nsExec::Exec 'taskkill /IM Gambiarra.exe /F'
  Sleep 1500
!macroend
