-- saveScene's only: a picture of some windows alone. The scene keeps the items of the frames named and of everything
-- under them (a child frame's regions too), none of the rest of the screen, and the box they stand in (with a small
-- margin), drawn by addonsim shot --scene on a transparent background.
local json = require("json")
local W = require("widgets")

local kept = G.CreateFrame("Frame", "SaveSceneKept", G.UIParent)
kept:SetSize(200, 100)
kept:SetPoint("TOPLEFT", G.UIParent, "TOPLEFT", 100, -50)
local keptTexture = kept:CreateTexture()
keptTexture:SetAllPoints()
keptTexture:SetColorTexture(0.2, 0.4, 0.8)
local child = G.CreateFrame("Frame", nil, kept)
child:SetSize(50, 50)
child:SetPoint("CENTER")
local childTexture = child:CreateTexture()
childTexture:SetAllPoints()
childTexture:SetColorTexture(0.8, 0.2, 0.2)

local other = G.CreateFrame("Frame", "SaveSceneOther", G.UIParent)
other:SetSize(100, 100)
other:SetPoint("BOTTOMRIGHT", G.UIParent, "BOTTOMRIGHT", -50, 50)
local otherTexture = other:CreateTexture()
otherTexture:SetAllPoints()
otherTexture:SetColorTexture(0.1, 0.8, 0.1)
wait(0.1)

saveScene("kept-only", { only = { "SaveSceneKept" } })
local file = io.open(scenariosDir .. "/.last-run/save-scene-only/kept-only.scene.json")
expect(file ~= nil, "the scene was saved")
local saved = json.decode(file:read("*a"))
file:close()

local ids = {}
for _, item in ipairs(saved.items) do
    ids[item.i] = true
end
expect(ids[W.state[keptTexture].id], "the frame's own region is kept")
expect(ids[W.state[childTexture].id], "and its child frame's")
expect(not ids[W.state[otherTexture].id], "another frame's is not")
expect(#saved.items == 2, "nothing else of the screen: " .. #saved.items .. " items")
expect(saved.transparent == true, "drawn with nothing behind it")
local crop = saved.crop
expect(
    crop and crop[1] == 92 and crop[2] == 42 and crop[3] == 216 and crop[4] == 116,
    "cut to the frame and a margin of 8: " .. (crop and table.concat(crop, ",") or "no crop")
)

-- A region drawn outside its frame's rectangle (a window's title strip above it) is still the window's: the box grows
-- to take it in
local titled = G.CreateFrame("Frame", "SaveSceneTitled", G.UIParent)
titled:SetSize(200, 100)
titled:SetPoint("TOPLEFT", G.UIParent, "TOPLEFT", 400, -200)
local strip = titled:CreateTexture()
strip:SetSize(200, 20)
strip:SetPoint("BOTTOMLEFT", titled, "TOPLEFT", 0, 0)
strip:SetColorTexture(0.6, 0.5, 0.2)
local body = titled:CreateTexture()
body:SetAllPoints()
body:SetColorTexture(0.3, 0.3, 0.3)
wait(0.1)
saveScene("titled", { only = { "SaveSceneTitled" } })
local titledFile = io.open(scenariosDir .. "/.last-run/save-scene-only/titled.scene.json")
local titledScene = json.decode(titledFile:read("*a"))
titledFile:close()
local box = titledScene.crop
expect(
    box and box[2] == 172 and box[4] == 136,
    "the box reaches up over the strip, a margin of 8 above it: " .. (box and table.concat(box, ",") or "no crop")
)
