package com.omnicast

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.net.Inet4Address
import java.net.NetworkInterface

class LanDiscoveryModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "LanDiscovery"

  @ReactMethod
  fun getLocalIpAddresses(promise: Promise) {
    val addresses = Arguments.createArray()

    try {
      val interfaces = NetworkInterface.getNetworkInterfaces()
      while (interfaces.hasMoreElements()) {
        val networkInterface = interfaces.nextElement()
        if (!networkInterface.isUp || networkInterface.isLoopback) continue

        val inetAddresses = networkInterface.inetAddresses
        while (inetAddresses.hasMoreElements()) {
          val address = inetAddresses.nextElement()
          val hostAddress = address.hostAddress ?: continue

          if (address is Inet4Address &&
              !address.isLoopbackAddress &&
              !hostAddress.startsWith("169.254.")) {
            addresses.pushString(hostAddress)
          }
        }
      }

      promise.resolve(addresses)
    } catch (error: Exception) {
      promise.reject("LAN_DISCOVERY_FAILED", error)
    }
  }
}
