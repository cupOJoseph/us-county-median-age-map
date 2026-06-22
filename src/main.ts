import { CountyMedianAgeMapApp } from "./map/countyMedianAgeMap";
import "./styles.css";

const root = document.querySelector<HTMLElement>("#app");

if (!root) {
  throw new Error("App root not found.");
}

new CountyMedianAgeMapApp(root);
