!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Install Shelf"
  !define MUI_WELCOMEPAGE_TEXT "Shelf Setup creates a desktop shortcut and adds Shelf to Open with for supported file types. Shelf registers shelf-link: links when it starts.$\r$\n$\r$\nYou can remove Shelf from Settings > Apps.$\r$\n$\r$\nSelect Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend
