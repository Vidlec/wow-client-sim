-- GetFramesRegisteredForEvent: the frames that registered an event, in the order they were created, and none that
-- let go of it.
local first, second, third = G.CreateFrame("Frame"), G.CreateFrame("Frame"), G.CreateFrame("Frame")
third:RegisterEvent("PLAYER_LEVEL_UP")
first:RegisterEvent("PLAYER_LEVEL_UP")
second:RegisterEvent("PLAYER_XP_UPDATE")
local function getOrder()
    local order = {}
    for _, frame in ipairs({ G.GetFramesRegisteredForEvent("PLAYER_LEVEL_UP") }) do
        local name = frame == first and "first" or frame == second and "second" or frame == third and "third"
        order[#order + 1] = name or nil
    end
    return table.concat(order, " ")
end
expect(getOrder() == "first third", "those registered, as created (" .. getOrder() .. ")")
first:UnregisterEvent("PLAYER_LEVEL_UP")
expect(getOrder() == "third", "one let go of it (" .. getOrder() .. ")")
third:UnregisterAllEvents()
expect(getOrder() == "", "and the other (" .. getOrder() .. ")")
