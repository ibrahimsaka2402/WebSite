const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();

async function listModels() {
    try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const response = await ai.models.list();
        // The SDK returns an object with a models property which is the array
        const modelArray = response.models || response;
        if (Array.isArray(modelArray)) {
            modelArray.forEach(m => console.log(m.name));
        } else {
            console.log('Result is not an array, keys:', Object.keys(response));
            if (response.models) {
                 response.models.forEach(m => console.log(m.name));
            }
        }
    } catch (err) {
        console.error('Error listing models:', err);
    }
}

listModels();
