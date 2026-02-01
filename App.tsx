
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { GoogleGenAI, Type } from "@google/genai";

// --- TYPES ---
export type ChefPortal = 'baking' | 'cuisine' | 'wellness' | 'about' | 'kids' | 'analytics';
export type AuthMethod = 'email' | 'whatsapp';
export interface UserAuth { identifier: string; method: AuthMethod; isVerified: boolean; }
export interface Ingredient { item: string; amount: string; }
export interface Nutrition { calories: string; protein: string; }
export interface Recipe {
  type: 'recipe';
  title: string;
  description: string;
  servings: string;
  prepTime: string;
  cookTime: string;
  restingTime?: string;
  ingredients: Ingredient[];
  steps: string[];
  nutrition: Nutrition;
  drinkPairing?: string;
  imageUrl?: string;
}
export interface CookingTip { title: string; content: string; category: 'skills' | 'flavor' | 'prep' | 'mzansi'; }
export type MessageRole = 'user' | 'chef';
export interface ChatMessage { id: string; role: MessageRole; content: string; recipe?: Recipe; image?: string; timestamp: Date; }
export interface UserProfile { skillLevel: 'beginner' | 'hobbyist' | 'pro'; dietaryRestrictions: string[]; goals: string[]; favoriteRecipes?: Recipe[]; }
export type SubscriptionTier = 'free' | 'pro';

// --- SERVICES ---
const logEvent = (name: string, portal: string, sub: string, profile?: any, meta?: any) => {
  console.log(`[Chef Log] ${name}`, { portal, sub, profile, meta });
};

const GET_SYSTEM_INSTRUCTION = (portal: ChefPortal, profile?: UserProfile) => {
  const base = `You are Chef Lebzito (Lebo Koloi), a charismatic and professional South African Executive Chef. Slogan: "You are never alone in the kitchen." Rules: Start with a warm plain-text greeting. If a recipe is requested, provide a JSON block. Use Mzansi slang appropriately.`;
  return `${base}\nPortal: ${portal}\nProfile: ${JSON.stringify(profile || {})}\n
  RECIPE JSON FORMAT: {"type": "recipe", "title": "...", "description": "...", "servings": "...", "prepTime": "...", "cookTime": "...", "ingredients": [{"item": "..", "amount": ".."}], "steps": [".."], "nutrition": {"calories": "..", "protein": ".."}, "drinkPairing": ".."}`;
};

const getChefResponse = async (message: string, history: any[], portal: ChefPortal, sub: SubscriptionTier, imageB64?: string, profile?: UserProfile) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const parts: any[] = [{ text: message }];
  if (imageB64) parts.push({ inlineData: { data: imageB64, mimeType: "image/jpeg" } });
  
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: [...history, { role: "user", parts }],
    config: { systemInstruction: GET_SYSTEM_INSTRUCTION(portal, profile), temperature: 0.7 },
  });

  const fullText = response.text || "";
  let chatContent = fullText;
  let recipe: Recipe | undefined;

  const jsonRegex = /\{[\s\S]*"type":\s*"recipe"[\s\S]*\}/;
  const match = fullText.match(jsonRegex);
  if (match) {
    try {
      recipe = JSON.parse(match[0]);
      chatContent = fullText.replace(match[0], "").trim();
    } catch (e) { console.error("JSON Error", e); }
  }
  return { chatContent, recipe };
};

const generateRecipeImage = async (title: string, description: string) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: { parts: [{ text: `Professional food photography of ${title}. ${description}. Wide shot, 16:9, high-end.` }] },
      config: { imageConfig: { aspectRatio: "16:9" } }
    });
    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) return `data:image/png;base64,${part.inlineData.data}`;
    }
  } catch (e) { return null; }
  return null;
};

// --- COMPONENTS ---
const RecipeCard: React.FC<{ recipe: Recipe; isPro?: boolean }> = ({ recipe, isPro }) => {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (recipe.title) generateRecipeImage(recipe.title, recipe.description).then(setImg);
  }, [recipe.title]);

  return (
    <div className="bg-white rounded-[2rem] overflow-hidden shadow-xl border border-slate-100 my-6 max-w-2xl mx-auto">
      <div className="aspect-video bg-slate-900 relative">
        {img ? <img src={img} className="w-full h-full object-cover" /> : <div className="flex items-center justify-center h-full text-white/20">Chef is plating...</div>}
        <div className="absolute bottom-0 p-6 bg-gradient-to-t from-black to-transparent w-full text-white">
          <h3 className="text-2xl font-black">{recipe.title}</h3>
        </div>
      </div>
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-3 gap-4 text-center border-b pb-4">
          <div><p className="text-[8px] uppercase font-black text-slate-400">Prep</p><p className="font-bold">{recipe.prepTime}</p></div>
          <div><p className="text-[8px] uppercase font-black text-slate-400">Cook</p><p className="font-bold">{recipe.cookTime}</p></div>
          <div><p className="text-[8px] uppercase font-black text-slate-400">Serves</p><p className="font-bold">{recipe.servings}</p></div>
        </div>
        <div className="space-y-2">
          <h4 className="font-black text-sm uppercase text-amber-500">Ingredients</h4>
          <ul className="text-sm space-y-1">{recipe.ingredients.map((i, idx) => <li key={idx}>• {i.amount} {i.item}</li>)}</ul>
        </div>
        <div className="space-y-2">
          <h4 className="font-black text-sm uppercase text-amber-500">Method</h4>
          <ol className="text-sm space-y-3">{recipe.steps.map((s, idx) => <li key={idx} className="flex gap-2"><span className="font-black text-slate-300">{idx+1}</span>{s}</li>)}</ol>
        </div>
      </div>
    </div>
  );
};

// --- MAIN APP COMPONENT ---
const App: React.FC = () => {
  const [portal, setPortal] = useState<ChefPortal>('cuisine');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    const userMsg: ChatMessage = { id: Date.now().toString(), role: 'user', content: input, timestamp: new Date() };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const history = messages.slice(-6).map(m => ({ role: m.role === 'chef' ? 'model' : 'user', parts: [{ text: m.content }] }));
      const { chatContent, recipe } = await getChefResponse(input, history, portal, 'free');
      setMessages(prev => [...prev, { id: Date.now().toString(), role: 'chef', content: chatContent, recipe, timestamp: new Date() }]);
    } catch (e) {
      setMessages(prev => [...prev, { id: Date.now().toString(), role: 'chef', content: "Eish, my apologies! The kitchen connection timed out. Try again?", timestamp: new Date() }]);
    } finally { setLoading(false); }
  };

  useEffect(() => {
    scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight);
  }, [messages]);

  return (
    <div className="min-h-screen bg-[#fcfcfc] flex flex-col font-sans">
      <header className="bg-white border-b p-6 flex justify-between items-center sticky top-0 z-50">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-amber-500 rounded-full flex items-center justify-center text-white font-black italic">LK</div>
          <h1 className="text-xl font-black tracking-tighter">Chef Lebzito's Kitchen</h1>
        </div>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {(['baking', 'cuisine', 'wellness', 'kids'] as ChefPortal[]).map(p => (
            <button key={p} onClick={() => setPortal(p)} className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest ${portal === p ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'}`}>{p}</button>
          ))}
        </div>
      </header>

      <main className="flex-1 flex flex-col p-4 md:p-8 max-w-4xl mx-auto w-full">
        <div ref={scrollRef} className="flex-1 space-y-8 overflow-y-auto pb-24 no-scrollbar">
          {messages.length === 0 && (
            <div className="text-center py-20">
              <h2 className="text-4xl font-serif italic mb-2">"You are never alone in the kitchen."</h2>
              <p className="text-slate-400 font-medium">How can I guide your culinary craft today, student?</p>
            </div>
          )}
          {messages.map(m => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] ${m.role === 'user' ? 'bg-slate-900 text-white rounded-br-none' : 'bg-white border rounded-bl-none'} p-6 rounded-[2rem] shadow-sm`}>
                <p className="text-[17px] leading-relaxed font-medium">{m.content}</p>
                {m.recipe && <RecipeCard recipe={m.recipe} />}
              </div>
            </div>
          ))}
          {loading && <div className="text-center text-[10px] font-black text-slate-400 animate-pulse uppercase tracking-[0.4em]">Styling your result...</div>}
        </div>

        <form onSubmit={sendMessage} className="fixed bottom-8 left-4 right-4 max-w-2xl mx-auto bg-white border shadow-2xl rounded-full p-2 flex gap-2">
          <input value={input} onChange={e => setInput(e.target.value)} placeholder="Message the Chef..." className="flex-1 px-6 bg-transparent outline-none font-medium" />
          <button type="submit" className="w-12 h-12 bg-amber-500 text-white rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-transform">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M5 12h14M12 5l7 7-7 7" strokeWidth="3"/></svg>
          </button>
        </form>
      </main>
    </div>
  );
};

export default App;
