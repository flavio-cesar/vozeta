// Reserva para navegador sem MediaStreamTrackProcessor. Só repassa as amostras.
class Input extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples) this.port.postMessage(samples.slice())
    return true
  }
}
registerProcessor('pcm-input', Input)
