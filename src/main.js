import { createApp } from 'vue'
import {
  PhArchive,
  PhX,
  PhQrCode,
  PhDeviceMobile,
  PhClipboardText,
  PhArrowsClockwise,
  PhArrowCounterClockwise,
  PhArrowDown,
  PhArrowLeft,
  PhArrowRight,
  PhArrowUp,
  PhArrowsDownUp,
  PhCalendarBlank,
  PhCaretDown,
  PhCaretRight,
  PhChatCircle,
  PhCheck,
  PhCheckCircle,
  PhClock,
  PhCode,
  PhCopy,
  PhDevices,
  PhDotsThree,
  PhDownloadSimple,
  PhFlipHorizontal,
  PhFolder,
  PhHardDrives,
  PhHeadphones,
  PhHouse,
  PhList,
  PhListBullets,
  PhMagnifyingGlass,
  PhMicrophone,
  PhMonitor,
  PhMusicNotes,
  PhNotePencil,
  PhPause,
  PhPencilSimple,
  PhPlay,
  PhPlugsConnected,
  PhPlus,
  PhRecord,
  PhScissors,
  PhSlidersHorizontal,
  PhStar,
  PhStop,
  PhTrash,
  PhUploadSimple,
  PhWaveform,
} from '@phosphor-icons/vue'
import App from './App.vue'
import marca from '../marca/marca.json'
import './style.css'
import { init, problem } from './store'
import { start } from './sync'
document.title = marca.nome
const app = createApp(App)
for (const [key, icon] of Object.entries({
  PhArchive,
  PhX,
  PhQrCode,
  PhDeviceMobile,
  PhClipboardText,
  PhArrowsClockwise,
  PhArrowCounterClockwise,
  PhArrowDown,
  PhArrowLeft,
  PhArrowRight,
  PhArrowUp,
  PhArrowsDownUp,
  PhCalendarBlank,
  PhCaretDown,
  PhCaretRight,
  PhChatCircle,
  PhCheck,
  PhCheckCircle,
  PhClock,
  PhCode,
  PhCopy,
  PhDevices,
  PhDotsThree,
  PhDownloadSimple,
  PhFlipHorizontal,
  PhFolder,
  PhHardDrives,
  PhHeadphones,
  PhHouse,
  PhList,
  PhListBullets,
  PhMagnifyingGlass,
  PhMicrophone,
  PhMonitor,
  PhMusicNotes,
  PhNotePencil,
  PhPause,
  PhPencilSimple,
  PhPlay,
  PhPlugsConnected,
  PhPlus,
  PhRecord,
  PhScissors,
  PhSlidersHorizontal,
  PhStar,
  PhStop,
  PhTrash,
  PhUploadSimple,
  PhWaveform,
}))
  app.component(key, icon)
app.config.errorHandler = (err) => {
  problem.value = 'Falha local. Guarde uma cópia antes de recarregar.'
  console.error(err)
}
init()
  .then(() => {
    app.mount('#app')
    start()
  })
  .catch(
    () =>
      (document.querySelector('#app').textContent =
        'Não foi possível abrir os dados locais. Verifique o armazenamento do navegador e recarregue.'),
  )
