require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');

async function run() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const testModels = ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-1.5-flash", "gemini-pro"];
  for (const model of testModels) {
    try {
      const response = await ai.models.generateContent({
        model: model,
        contents: "Hello!",
      });
      console.log(`Model ${model} WORKS! -> ${response.text}`);
    } catch (e) {
      console.log(`Model ${model} FAILED: ${e.message || e}`);
    }
  }
}
run().catch(console.error);
