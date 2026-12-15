import { registerRootComponent } from 'expo';

// Background location task (Loomodex Drivers) must be defined before the app renders.
import './src/backgroundLocation';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
