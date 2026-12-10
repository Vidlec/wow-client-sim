-- saveScene's only: a picture of some windows alone. The scene keeps the items of the frames named and of everything
-- under them (a child frame's regions too), none of the rest of the screen, and the box round their frames (with a
-- margin, 16 unless told), drawn by addonsim shot --scene on a transparent background.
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
expect(saved.isClear == true, "drawn with nothing behind it")
local crop = saved.crop
expect(
    crop and crop[1] == 84 and crop[2] == 34 and crop[3] == 232 and crop[4] == 132,
    "cut to the frame and a margin of 16: " .. (crop and table.concat(crop, ",") or "no crop")
)

-- A child frame outside its window's rectangle (a title bar above it) is still the window's: the box grows to take it
-- in. By frames, not by what they draw (a window's border art has see-through padding past its edge).
local titled = G.CreateFrame("Frame", "SaveSceneTitled", G.UIParent)
titled:SetSize(200, 100)
titled:SetPoint("TOPLEFT", G.UIParent, "TOPLEFT", 400, -200)
local body = titled:CreateTexture()
body:SetAllPoints()
body:SetColorTexture(0.3, 0.3, 0.3)
local titleBar = G.CreateFrame("Frame", nil, titled)
titleBar:SetSize(200, 20)
titleBar:SetPoint("BOTTOMLEFT", titled, "TOPLEFT", 0, 0)
local strip = titleBar:CreateTexture()
strip:SetAllPoints()
strip:SetColorTexture(0.6, 0.5, 0.2)
wait(0.1)
saveScene("titled", { only = { "SaveSceneTitled" }, margin = 4 })
local titledFile = io.open(scenariosDir .. "/.last-run/save-scene-only/titled.scene.json")
local titledScene = json.decode(titledFile:read("*a"))
titledFile:close()
local box = titledScene.crop
expect(
    box and box[1] == 396 and box[2] == 176 and box[3] == 208 and box[4] == 128,
    "the box reaches up over the title bar, the margin of 4 round it: " .. (box and table.concat(box, ",") or "no crop")
)
