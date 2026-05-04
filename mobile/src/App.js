import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { StatusBar } from 'react-native';
import JoinScreen from './screens/JoinScreen';
import WatchScreen from './screens/WatchScreen';
import QRScanScreen from './screens/QRScanScreen';

const Stack = createStackNavigator();

const linking = {
  prefixes: ['streamdrop://'],
  config: {
    screens: {
      Join: 'join',
      Watch: 'watch',
      QRScan: 'scan',
    },
  },
};

export default function App() {
  return (
    <NavigationContainer linking={linking}>
      <StatusBar barStyle="light-content" backgroundColor="#09090B" />
      <Stack.Navigator
        initialRouteName="Join"
        screenOptions={{
          headerShown: false,
          cardStyle: { backgroundColor: '#09090B' },
          animationEnabled: true,
        }}
      >
        <Stack.Screen name="Join" component={JoinScreen} />
        <Stack.Screen name="QRScan" component={QRScanScreen} />
        <Stack.Screen name="Watch" component={WatchScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
