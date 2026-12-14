/**
 * A screen over the tabs opens from «Daha çox» too (2026-12-14, found on the
 * emulator): the bell and «Bildirişlər» there did nothing. The real navigators.
 */
import React from "react"
import { Text } from "react-native"
import TestRenderer, { act } from "react-test-renderer"
import { createNavigationContainerRef, NavigationContainer, useNavigation } from "@react-navigation/native"
import { createNativeStackNavigator } from "@react-navigation/native-stack"
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"

const Root = createNativeStackNavigator<any>(), Tab = createBottomTabNavigator<any>(), More = createNativeStackNavigator<any>()
const seen: Record<string, any> = {}
const Screen = (name: string) => function Named() { seen[name] = useNavigation<any>(); return <Text>{name}</Text> }
const Today = Screen("Today"), MoreHome = Screen("MoreHome"), Messages = Screen("Messages"), Notifications = Screen("Notifications")
const MoreStack = () => <More.Navigator><More.Screen name="MoreHome" component={MoreHome} /><More.Screen name="Messages" component={Messages} /></More.Navigator>
const Tabs = () => <Tab.Navigator><Tab.Screen name="Today" component={Today} /><Tab.Screen name="More" component={MoreStack} /></Tab.Navigator>

it("opens a root screen from a stack inside a tab", async () => {
  const ref = createNavigationContainerRef<any>()
  await act(async () => { TestRenderer.create(<NavigationContainer ref={ref}><Root.Navigator><Root.Screen name="Main" component={Tabs} /><Root.Screen name="Notifications" component={Notifications} /></Root.Navigator></NavigationContainer>) })
  await act(async () => { seen.Today.navigate("More") })
  expect(ref.getCurrentRoute()?.name).toBe("MoreHome")
  await act(async () => { seen.MoreHome.navigate("Notifications") })
  expect(ref.getCurrentRoute()?.name).toBe("Notifications")
})
