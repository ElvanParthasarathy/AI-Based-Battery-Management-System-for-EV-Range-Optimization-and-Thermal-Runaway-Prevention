import {train} from './experiment.js'
self.onmessage=e=>self.postMessage(train(e.data))
