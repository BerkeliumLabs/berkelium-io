"use client";

import { useState, useCallback } from "react";
import {
  ReactFlow,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  ColorMode,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useTheme } from "next-themes";
import { AGENT_NODES } from "./agent-nodes";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

const initialNodes = AGENT_NODES;
const initialEdges = [{ id: "n1-n2", source: "n1", target: "n2" }];

export default function AgentBuilderPage() {
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);
  const { theme } = useTheme();

  const onNodesChange: OnNodesChange<(typeof initialNodes)[number]> = useCallback(
    (changes) =>
      setNodes((nodesSnapshot) => applyNodeChanges(changes, nodesSnapshot)),
    []
  );
  const onEdgesChange: OnEdgesChange<(typeof initialEdges)[number]> = useCallback(
    (changes) =>
      setEdges((edgesSnapshot) => applyEdgeChanges(changes, edgesSnapshot)),
    []
  );
  const onConnect: OnConnect = useCallback(
    (params) =>
      setEdges((edgesSnapshot) => addEdge(params, edgesSnapshot)),
    []
  );

  return (
    <div className="h-[calc(100vh-64px)] w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        colorMode={theme as ColorMode}
        fitView
      >
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
        <Controls />
        <MiniMap />
        <Button
          className="absolute top-4 right-4 cursor-pointer z-50"
          variant={"secondary"}
          size={"icon"}
        >
          <Plus />
        </Button>
      </ReactFlow>
    </div>
  );
}
