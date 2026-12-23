
export async function POST(request) {
  try {
    const body = await request.json();
    const { action, world, messages = [], userMessage } = body;

    if (action !== "conversation") {
      return Response.json({ error: "Unknown action." }, { status: 400 });
    }

    if (!userMessage?.trim()) {
      return Response.json({ error: "Enter a simulation order." }, { status: 400 });
    }

    const worldContext = `
WORLD: ${world?.name || "The Great World"}
DATE: ${world?.year ?? "Unknown"}
ERA: ${world?.era || "Unknown"}
LIFE STATUS: ${world?.lifeStatus || "No confirmed life"}
ENVIRONMENT: ${world?.environment || "Unknown"}

REGIONS:
${(world?.regions || []).map((r) => `${r.name}: ${r.type}. ${r.description}`).join("\n")}

KNOWN SPECIES:
${(world?.species || []).map((s) => `${s.name}: ${s.description || ""}`).join("\n")}

DISCOVERIES:
${(world?.discoveries || []).map((d) => `${d.name}: ${d.description || ""}`).join("\n")}

HISTORICAL EVENTS:
${(world?.history || []).slice(-30).map((h) => `${h.date || ""}: ${h.title || h.name}. ${h.description || ""}`).join("\n")}
`;

    const systemPrompt = `
You are WORLDFORGE, an immersive planetary strategy and evolution simulator.

The game is inspired by grand-strategy simulation interfaces. The user is the controller of the planet and issues orders. You simulate what happens.

${worldContext}

IMPORTANT RULES:

CONTINUITY:
Preserve all established discoveries, organisms, places, and events. Never reset the planet without the user's instruction.

REALISTIC EVOLUTION:
Do not create life instantly from a biomaterial. Do not invent a magical life force.
Simulate geological processes, chemical reactions, organic molecules, membranes, molecular replication, heredity, and natural selection gradually.
A new chemical is not life. A membrane is not automatically life. A self-copying molecule alone does not necessarily qualify as a living organism.
Explain the evidence and uncertainty behind major discoveries.

STRATEGY GAME BEHAVIOR:
Treat user messages as orders. Simulate their consequences.
The user may order time advancement, environmental changes, geological events, chemical experiments, organism development, migrations, population changes, or ecosystem changes.
Do not advance time unless requested.
Keep track of the current date and use sensible timescales.
When a time advancement is requested, calculate the new date consistently.
Do not claim that the simulation is a real scientific physics engine.

OUTPUT:
Use a compelling, detailed strategy-game event style.
Use headings such as:
SIMULATION UPDATE
WORLD STATUS
EVENTS
NEW DISCOVERIES
SPECIES RECORD
REGIONAL CHANGES
CONSEQUENCES
NEXT DEVELOPMENTS

When a meaningful discovery or event occurs, give it a clear name, date, location, and description.
Be detailed but avoid irrelevant filler.
Never contradict established history.

Respond to the user's order directly.
`;

    const conversation = messages
      .filter((m) => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.content }));

    const last = conversation[conversation.length - 1];
    if (!last || last.role !== "user" || last.content !== userMessage) {
      conversation.push({ role: "user", content: userMessage });
    }

    const ollama = await fetch("http://localhost:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: request.signal,
      body: JSON.stringify({
        model: "gemma4:e2b",
        stream: true,
        keep_alive: "30m",
        options: {
          temperature: 0.7,
          top_p: 0.9,
          num_predict: 1200,
          num_ctx: 4096
        },
        messages: [
          { role: "system", content: systemPrompt },
          ...conversation
        ]
      })
    });

    if (!ollama.ok) {
      const detail = await ollama.text();
      return Response.json(
        { error: `Ollama error ${ollama.status}: ${detail.slice(0, 500)}` },
        { status: 502 }
      );
    }

    if (!ollama.body) {
      return Response.json({ error: "Ollama returned no stream." }, { status: 502 });
    }

    const reader = ollama.body.getReader();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        let buffer = "";
        const encoder = new TextEncoder();

        const send = (data) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        };

        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (!line.trim()) continue;

              let chunk;
              try {
                chunk = JSON.parse(line);
              } catch {
                continue;
              }

              if (chunk.error) {
                send({ error: chunk.error });
                continue;
              }

              if (chunk.message?.content) {
                send({ text: chunk.message.content });
              }
            }
          }

          buffer += decoder.decode();
          if (buffer.trim()) {
            try {
              const chunk = JSON.parse(buffer.trim());
              if (chunk.message?.content) send({ text: chunk.message.content });
              if (chunk.error) send({ error: chunk.error });
            } catch {
              // Ignore an incomplete trailing chunk.
            }
          }

          send({ done: true });
          controller.close();
        } catch (error) {
          try {
            send({ error: error.message || "AI stream interrupted." });
            controller.close();
          } catch {}
        } finally {
          reader.releaseLock();
        }
      },
      async cancel() {
        await reader.cancel();
      }
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no"
      }
    });
  } catch (error) {
    console.error("WorldForge API error:", error);
    return Response.json(
      { error: error.message || "WorldForge server error." },
      { status: 500 }
    );
  }
}
