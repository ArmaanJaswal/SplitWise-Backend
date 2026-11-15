import express from "express"
import type { Request,Response } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { db } from "../prisma/db";

const router = express.Router();


router.post("/",authMiddleware,async(req:Request,res:Response)=>{
    try{
        const userId = req.userId;
        const {groupName} = req.body;

        if(!groupName){
            return res.status(401).json({message:"Group Name is required"});
        }

        const result = await db.transaction(async(tx)=>{
            const group =await tx.orm.public.Group.create({
                name:groupName
            })

            const addMember = await tx.orm.public.GroupMember.create({
                userId:userId,
                groupId:group.id
            })

            return {groupName:group, memberAdded:addMember.userId};
        })

        return res.status(201).json({message:"Group Created Successfully",result});

    }catch(err){
        console.log("Error while creating group",err);
        return res.status(500).json({message:"Something Went Wrong"});
    }
})

router.get("/",authMiddleware,async(req:Request,res:Response)=>{
    try{
        const userId = req.userId;

        const foundGroups = await db.orm.public.GroupMember.where({userId}).include("group").all();

        console.log(foundGroups);

        if(foundGroups.length==0){
            return res.status(404).json({message:"You are not in any group"});
        }

        return res.status(200).json({message:"Groups Fetched Successfully",name:foundGroups.map(item=>item.group)})

    }catch(err){
        console.log("Error while fetching groups",err);
        return res.status(500).json({message:"Something went wrong"})
    }
})

router.get("/:id",authMiddleware,async (req:Request,res:Response)=>{
    try{
        const userId = req.userId;
        const {id} = req.params;
        const groupId = Number(id);

        if(!Number.isInteger(groupId)){
            return res.status(400).json({message:"Invalid group id"});
        }

        const groupExists = await db.orm.public.Group.where({id:groupId}).first();

        if(!groupExists){
            return res.status(404).json({message:"No group found"});
        }

        const joinedStatus = await db.orm.public.GroupMember.where({userId:userId,groupId:groupId}).first();
        if(!joinedStatus){
            return res.status(403).json({message:"You are not a member of this group"});
        }

        const members = await db.orm.public.GroupMember.where({groupId:groupId}).include("user").all();

        return res.status(200).json({
            message:"Group Members are",
            members:members.map(m=>({
                id:m.user.id,
                name:m.user.name,
                email:m.user.email,
                joinedAt:m.joinedAt,
            })),
        });

    }catch(err){
        console.log("Error While Fetching members of a group",err);
        return res.status(500).json({message:"Something Went Wrong"})
    }
})

router.patch("/:id",authMiddleware,async (req:Request,res:Response)=>{
    try{
         const userId = req.userId;
        const {id} = req.params;
        const {groupName} = req.body;
        const groupId = Number(id);

        if(!Number.isInteger(groupId)){
            return res.status(400).json({message:"Invalid group id"});
        }

        if(typeof groupName !== "string" || groupName.trim() === ""){
            return res.status(400).json({message:"Group name is required"});
        }

        const groupExists = await db.orm.public.Group.where({id:groupId}).first();

        if(!groupExists){
            return res.status(404).json({message:"No group found"});
        }

        const joinedStatus = await db.orm.public.GroupMember.where({userId:userId,groupId:groupId}).first();
        if(!joinedStatus){
            return res.status(403).json({message:"You are not a member of this group"});
        }

        const updatedGroup = await db.orm.public.Group.where({id:groupId}).update({name:groupName.trim()});

        if(!updatedGroup){
            return res.status(400).json({message:"Error while updating group name"});
        }

        return res.status(200).json({message:"Group name changed successfully",group:updatedGroup});
    }catch(err){
        console.log("Error while updating group name",err);
        return res.status(500).json({message:"Something Went Wrong"});
    }
})


router.post("/:id/members",authMiddleware,async (req:Request,res:Response)=>{
    try{
        const userId = req.userId;
        const {email} = req.body;

        const {id} = req.params;
        const groupId = Number(id);

        if(!Number.isInteger(groupId)){
            return res.status(400).json({message:"Invalid group id"});
        }

        if(!email){
            return res.status(400).json({message:"Email is Required"});
        }

        const existingMember = await db.orm.public.GroupMember.where({userId:userId,groupId:groupId}).first();

        if(!existingMember){
            return res.status(403).json({message:"You are not a member of the group"});
        }

        const foundUser = await db.orm.public.User.where({email:email}).first();

        if(!foundUser){
            return res.status(404).json({message:"No user with this email exists"});
        }

        const alreadyJoined = await db.orm.public.GroupMember.where({userId:foundUser.id,groupId:groupId}).first();
        
        if(alreadyJoined){
            return res.status(409).json({message:`${email} is already a member of group`});
        }

        await db.orm.public.GroupMember.create({userId:foundUser.id,groupId:groupId});

        return res.status(201).json({message:"Member Added Successfully"});
    }catch(err){
        console.log("Error while adding a new member",err);
        return res.status(500).json({message:"Someting Went Wrong"})
    }
})

export default router;